import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { HttpException, HttpStatus, Inject, Injectable } from "@nestjs/common";
import type { AppPrismaClient, VerificationPurpose } from "@jewellery/database";

import { PRISMA } from "../../prisma/prisma.module";
import { MessagingService } from "../messaging/messaging.service";

export const CODE_TTL_MS = 10 * 60 * 1000;
export const LINK_TTL_MS = 60 * 60 * 1000;
export const RESET_TOKEN_TTL_MS = 10 * 60 * 1000;
export const RESEND_COOLDOWN_MS = 60 * 1000;
export const MAX_CODE_ATTEMPTS = 5;

export type CodeChannel = "SMS" | "EMAIL";

/**
 * One-time codes (SMS or email), single-use email links, and single-use reset tokens. Only SHA-256 hashes
 * are stored. A code can be tried five times, and each code, link or token works once.
 */
@Injectable()
export class VerificationService {
  constructor(
    @Inject(PRISMA) private readonly prisma: AppPrismaClient,
    private readonly messaging: MessagingService,
  ) {}

  /** Sends a new six-digit code by SMS or email and voids any earlier unused code for the same purpose. */
  async sendCode(
    channel: CodeChannel,
    destination: string,
    purpose: VerificationPurpose,
    userId: string | null,
  ): Promise<void> {
    const latest = await this.prisma.verificationCode.findFirst({
      where: { destination, purpose, channel },
      orderBy: { createdAt: "desc" },
    });
    if (latest && Date.now() - latest.createdAt.getTime() < RESEND_COOLDOWN_MS) {
      throw new HttpException(
        "Please wait a minute before requesting another code.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.verificationCode.updateMany({
        where: { destination, purpose, channel, consumedAt: null },
        data: { consumedAt: now },
      }),
      this.prisma.verificationCode.create({
        data: {
          userId,
          purpose,
          channel,
          destination,
          codeHash: sha256(code),
          expiresAt: new Date(now.getTime() + CODE_TTL_MS),
        },
      }),
    ]);
    if (channel === "SMS") {
      await this.messaging.sendOtp(destination, code);
    } else {
      await this.messaging.sendCodeEmail(destination, code, purpose);
    }
  }

  /** Checks a code. Returns true once, and only while the code is unused, unexpired and under the attempt limit. */
  async checkCode(
    channel: CodeChannel,
    destination: string,
    purpose: VerificationPurpose,
    code: string,
  ): Promise<boolean> {
    const row = await this.prisma.verificationCode.findFirst({
      where: {
        destination,
        purpose,
        channel,
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: "desc" },
    });
    if (!row || row.attempts >= MAX_CODE_ATTEMPTS) return false;

    await this.prisma.verificationCode.update({
      where: { id: row.id },
      data: { attempts: { increment: 1 } },
    });
    if (!safeEqualHex(row.codeHash, sha256(code))) return false;

    const consumed = await this.prisma.verificationCode.updateMany({
      where: { id: row.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    return consumed.count === 1;
  }

  sendSmsCode(phone: string, purpose: VerificationPurpose, userId: string | null): Promise<void> {
    return this.sendCode("SMS", phone, purpose, userId);
  }

  checkSmsCode(phone: string, purpose: VerificationPurpose, code: string): Promise<boolean> {
    return this.checkCode("SMS", phone, purpose, code);
  }

  /**
   * Issues a single-use token for the next step of a flow, such as setting a new password after the code was
   * checked. The raw token is returned to the caller once; only its hash is stored.
   */
  async issueToken(
    userId: string,
    purpose: VerificationPurpose,
    ttlMs: number,
  ): Promise<{ token: string; expiresAt: Date }> {
    const token = randomBytes(32).toString("base64url");
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlMs);
    await this.prisma.$transaction([
      this.prisma.verificationCode.updateMany({
        where: { userId, purpose, channel: "TOKEN", consumedAt: null },
        data: { consumedAt: now },
      }),
      this.prisma.verificationCode.create({
        data: {
          userId,
          purpose,
          channel: "TOKEN",
          destination: "token",
          codeHash: sha256(token),
          expiresAt,
        },
      }),
    ]);
    return { token, expiresAt };
  }

  /** Uses a token once. Returns the user it was issued to, or null when it is unknown, used or expired. */
  async consumeToken(
    token: string,
    purpose: VerificationPurpose,
  ): Promise<{ userId: string } | null> {
    const row = await this.prisma.verificationCode.findFirst({
      where: {
        codeHash: sha256(token),
        purpose,
        channel: "TOKEN",
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
    });
    if (!row?.userId) return null;

    const consumed = await this.prisma.verificationCode.updateMany({
      where: { id: row.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    return consumed.count === 1 ? { userId: row.userId } : null;
  }

  /** Creates a single-use link token for email. The raw token goes in the email; only its hash is stored. */
  async createLink(userId: string, purpose: VerificationPurpose, email: string): Promise<string> {
    const token = randomBytes(32).toString("base64url");
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.verificationCode.updateMany({
        where: { userId, purpose, channel: "EMAIL", consumedAt: null },
        data: { consumedAt: now },
      }),
      this.prisma.verificationCode.create({
        data: {
          userId,
          purpose,
          channel: "EMAIL",
          destination: email,
          codeHash: sha256(token),
          expiresAt: new Date(now.getTime() + LINK_TTL_MS),
        },
      }),
    ]);
    return token;
  }

  /** Uses a link token once. Returns the user it was issued to, or null when it is unknown, used or expired. */
  async consumeLink(
    token: string,
    purpose: VerificationPurpose,
  ): Promise<{ userId: string } | null> {
    const row = await this.prisma.verificationCode.findFirst({
      where: {
        codeHash: sha256(token),
        purpose,
        channel: "EMAIL",
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
    });
    if (!row?.userId) return null;

    const consumed = await this.prisma.verificationCode.updateMany({
      where: { id: row.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    return consumed.count === 1 ? { userId: row.userId } : null;
  }
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function safeEqualHex(a: string, b: string): boolean {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}

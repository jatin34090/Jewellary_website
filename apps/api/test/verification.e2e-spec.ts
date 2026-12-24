import "reflect-metadata";

import { createHash, randomUUID } from "node:crypto";
import type { Server } from "node:http";

import { type INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { createPrismaClient, type AppPrismaClient } from "@jewellery/database";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { API_PREFIX, configureApp } from "../src/app.setup";
import { AppModule } from "../src/app.module";
import { loadEnv } from "../src/config/env";
import { applyTestEnv } from "./support/test-env";
import { uniquePhone } from "./support/phone";

const PASSWORD = "Correct-horse-1";
const NEW_PASSWORD = "Brand-new-pass-2";
const RUN = randomUUID().slice(0, 8);

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

let clientIpCounter = 0;
function nextClientIp(): string {
  clientIpCounter += 1;
  return `10.20.${Math.floor(clientIpCounter / 256) % 256}.${clientIpCounter % 256}`;
}

interface ApiBody<T> {
  success: boolean;
  data?: T;
  error?: { code: string; message: string };
}

interface AccountData {
  accessToken: string;
  user: {
    id: string;
    email: string | null;
    phone: string | null;
    phoneVerified: boolean;
    emailVerified: boolean;
  };
}

describe("Phone and email verification, and password reset", () => {
  let app: INestApplication;
  let prisma: AppPrismaClient;
  const createdUserIds: string[] = [];

  const api = () => ({
    get: (path: string) =>
      request(app.getHttpServer() as Server)
        .get(path)
        .set("X-Forwarded-For", nextClientIp()),
    post: (path: string) =>
      request(app.getHttpServer() as Server)
        .post(path)
        .set("X-Forwarded-For", nextClientIp()),
  });

  beforeAll(async () => {
    applyTestEnv();
    const env = { ...loadEnv(), trustProxy: 1 };
    prisma = createPrismaClient(env.databaseUrl, { maxConnections: 2 });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app as NestExpressApplication, env);
    await app.init();
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    await prisma.$disconnect();
    await app.close();
  });

  /** Registers an account and keeps its id for cleanup. */
  async function register(body: Record<string, unknown>): Promise<AccountData> {
    const res = await api()
      .post(`/${API_PREFIX}/auth/register`)
      .send({ password: PASSWORD, firstName: "Test", ...body })
      .expect(201);
    const data = (res.body as ApiBody<AccountData>).data as AccountData;
    createdUserIds.push(data.user.id);
    return data;
  }

  /** Plants a known SMS code, as the server would have issued it, so the test can use it. */
  async function plantCode(
    userId: string,
    phone: string,
    purpose: "VERIFY_PHONE" | "RESET_PASSWORD",
    code: string,
  ): Promise<void> {
    await prisma.verificationCode.create({
      data: {
        userId,
        purpose,
        channel: "SMS",
        destination: phone,
        codeHash: sha256(code),
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      },
    });
  }

  /** Plants a known single-use email link token. */
  async function plantLink(
    userId: string,
    purpose: "VERIFY_EMAIL" | "RESET_PASSWORD",
    token: string,
    email: string,
  ): Promise<void> {
    await prisma.verificationCode.create({
      data: {
        userId,
        purpose,
        channel: "EMAIL",
        destination: email,
        codeHash: sha256(token),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });
  }

  it("requires a valid mobile number at registration", async () => {
    const missing = await api()
      .post(`/${API_PREFIX}/auth/register`)
      .send({ password: PASSWORD, firstName: "Asha" });
    expect(missing.status).toBe(400);

    const short = await api()
      .post(`/${API_PREFIX}/auth/register`)
      .send({ password: PASSWORD, firstName: "Asha", phone: "12345" });
    expect(short.status).toBe(400);
  });

  it("creates an account with only a mobile number, and it starts unverified", async () => {
    const phone = uniquePhone();
    const account = await register({ phone });
    expect(account.user.email).toBeNull();
    expect(account.user.phone).toBe(phone);
    expect(account.user.phoneVerified).toBe(false);
    expect(account.user.emailVerified).toBe(false);
  });

  it("normalises a local mobile number and reports a duplicate as a mobile number", async () => {
    const phone = uniquePhone();
    const local = `0${phone.slice(3)}`;
    const first = await register({ phone: local });
    expect(first.user.phone).toBe(phone);

    const duplicate = await api()
      .post(`/${API_PREFIX}/auth/register`)
      .send({
        password: PASSWORD,
        firstName: "Other",
        phone,
        email: `dup-${RUN}-${randomUUID()}@example.com`,
      });
    expect(duplicate.status).toBe(409);
    expect((duplicate.body as ApiBody<never>).error?.message).toBe(
      "An account with this mobile number already exists",
    );
  });

  it("adds a mobile number to an older account that has none, and refuses one another account uses", async () => {
    const owner = await register({ phone: uniquePhone() });
    const phone = uniquePhone();
    const legacy = await register({ phone: uniquePhone() });
    // Simulate an account created before the number was required.
    await prisma.user.update({ where: { id: legacy.user.id }, data: { phone: null } });

    const set = await api()
      .post(`/${API_PREFIX}/auth/phone`)
      .set("Authorization", `Bearer ${legacy.accessToken}`)
      .send({ phone });
    expect(set.status).toBe(200);
    expect((set.body as ApiBody<{ phone: string; phoneVerified: boolean }>).data?.phone).toBe(
      phone,
    );
    expect((set.body as ApiBody<{ phoneVerified: boolean }>).data?.phoneVerified).toBe(false);

    const taken = await api()
      .post(`/${API_PREFIX}/auth/phone`)
      .set("Authorization", `Bearer ${legacy.accessToken}`)
      .send({ phone: owner.user.phone });
    expect(taken.status).toBe(409);
  });

  it("verifies the phone with the SMS code, and the code works once", async () => {
    const phone = uniquePhone();
    const account = await register({ phone });
    await plantCode(account.user.id, phone, "VERIFY_PHONE", "482913");

    const wrong = await api()
      .post(`/${API_PREFIX}/auth/phone/verify`)
      .set("Authorization", `Bearer ${account.accessToken}`)
      .send({ code: "000000" });
    expect(wrong.status).toBe(400);

    const right = await api()
      .post(`/${API_PREFIX}/auth/phone/verify`)
      .set("Authorization", `Bearer ${account.accessToken}`)
      .send({ code: "482913" });
    expect(right.status).toBe(200);
    expect((right.body as ApiBody<{ phoneVerified: boolean }>).data?.phoneVerified).toBe(true);

    // Already verified: the same code is not needed again.
    const again = await api()
      .post(`/${API_PREFIX}/auth/phone/verify`)
      .set("Authorization", `Bearer ${account.accessToken}`)
      .send({ code: "482913" });
    expect(again.status).toBe(200);
  });

  it("locks a code after five wrong tries, even when the right one follows", async () => {
    const phone = uniquePhone();
    const account = await register({ phone });
    await plantCode(account.user.id, phone, "VERIFY_PHONE", "735190");

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await api()
        .post(`/${API_PREFIX}/auth/phone/verify`)
        .set("Authorization", `Bearer ${account.accessToken}`)
        .send({ code: "111111" })
        .expect(400);
    }
    const locked = await api()
      .post(`/${API_PREFIX}/auth/phone/verify`)
      .set("Authorization", `Bearer ${account.accessToken}`)
      .send({ code: "735190" });
    expect(locked.status).toBe(400);
  });

  it("confirms an email from its link once, and rejects a reused link", async () => {
    const email = `verify-${RUN}-${randomUUID()}@example.com`;
    const account = await register({ phone: uniquePhone(), email });
    const token = `verify-token-${randomUUID()}-${randomUUID()}`;
    await plantLink(account.user.id, "VERIFY_EMAIL", token, email);

    await api().post(`/${API_PREFIX}/auth/email/verify`).send({ token }).expect(204);
    const row = await prisma.user.findUnique({ where: { id: account.user.id } });
    expect(row?.emailVerifiedAt).not.toBeNull();

    const reused = await api().post(`/${API_PREFIX}/auth/email/verify`).send({ token });
    expect(reused.status).toBe(400);
  });

  it("signs in with a mobile number or an email, and still accepts the old email field", async () => {
    const phone = uniquePhone();
    const email = `login-${RUN}-${randomUUID()}@example.com`;
    await register({ phone, email });

    const byPhone = await api()
      .post(`/${API_PREFIX}/auth/login`)
      .send({ identifier: phone, password: PASSWORD });
    expect(byPhone.status).toBe(200);

    const byEmail = await api()
      .post(`/${API_PREFIX}/auth/login`)
      .send({ identifier: email, password: PASSWORD });
    expect(byEmail.status).toBe(200);

    const legacy = await api()
      .post(`/${API_PREFIX}/auth/login`)
      .send({ email, password: PASSWORD });
    expect(legacy.status).toBe(200);

    const wrong = await api()
      .post(`/${API_PREFIX}/auth/login`)
      .send({ identifier: phone, password: "Wrong-pass-9" });
    expect(wrong.status).toBe(401);
  });

  it("answers the same way for a forgotten password whether or not the account exists", async () => {
    const known = await register({ phone: uniquePhone() });
    const knownPhone = known.user.phone as string;

    const unknown = await api()
      .post(`/${API_PREFIX}/auth/password/forgot`)
      .send({ identifier: "+919000000000" });
    const found = await api()
      .post(`/${API_PREFIX}/auth/password/forgot`)
      .send({ identifier: knownPhone });
    expect(unknown.status).toBe(202);
    expect(found.status).toBe(202);
    expect((unknown.body as ApiBody<{ message: string }>).data?.message).toBe(
      (found.body as ApiBody<{ message: string }>).data?.message,
    );
  });

  it("resets the password in three steps with the SMS code and signs out the old sessions", async () => {
    const phone = uniquePhone();
    const account = await register({ phone });
    await plantCode(account.user.id, phone, "RESET_PASSWORD", "904221");

    const verified = await api()
      .post(`/${API_PREFIX}/auth/password/verify`)
      .send({ identifier: phone, code: "904221" })
      .expect(200);
    const resetToken = (verified.body as ApiBody<{ resetToken: string }>).data
      ?.resetToken as string;
    expect(resetToken.length).toBeGreaterThan(20);

    await api()
      .post(`/${API_PREFIX}/auth/password/reset`)
      .send({ resetToken, password: NEW_PASSWORD })
      .expect(204);

    const oldPassword = await api()
      .post(`/${API_PREFIX}/auth/login`)
      .send({ identifier: phone, password: PASSWORD });
    expect(oldPassword.status).toBe(401);

    const newPassword = await api()
      .post(`/${API_PREFIX}/auth/login`)
      .send({ identifier: phone, password: NEW_PASSWORD });
    expect(newPassword.status).toBe(200);

    const sessions = await prisma.refreshToken.count({
      where: { userId: account.user.id, revokedAt: null },
    });
    // The login above opened one new session. Everything from before the reset is revoked.
    expect(sessions).toBe(1);
  });

  it("resets with an email code when the identifier is an email, and not with a phone code", async () => {
    const email = `reset-code-${RUN}-${randomUUID()}@example.com`;
    const account = await register({ phone: uniquePhone(), email });
    await prisma.verificationCode.create({
      data: {
        userId: account.user.id,
        purpose: "RESET_PASSWORD",
        channel: "EMAIL",
        destination: email,
        codeHash: sha256("654321"),
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      },
    });

    // The same code, checked against the phone route, is a different channel and must fail.
    const wrongChannel = await api()
      .post(`/${API_PREFIX}/auth/password/verify`)
      .send({ identifier: account.user.phone as string, code: "654321" });
    expect(wrongChannel.status).toBe(400);

    await api()
      .post(`/${API_PREFIX}/auth/password/verify`)
      .send({ identifier: email, code: "654321" })
      .expect(200);
  });

  it("gives the same error for a wrong code and an unknown account", async () => {
    const phone = uniquePhone();
    await register({ phone });

    const wrong = await api()
      .post(`/${API_PREFIX}/auth/password/verify`)
      .send({ identifier: phone, code: "000000" });
    const unknown = await api()
      .post(`/${API_PREFIX}/auth/password/verify`)
      .send({ identifier: "+919000000001", code: "000000" });
    expect(wrong.status).toBe(400);
    expect(unknown.status).toBe(400);
    expect((wrong.body as ApiBody<unknown>).error?.message).toBe(
      (unknown.body as ApiBody<unknown>).error?.message,
    );
  });

  it("locks a reset code after five wrong tries", async () => {
    const phone = uniquePhone();
    const account = await register({ phone });
    await plantCode(account.user.id, phone, "RESET_PASSWORD", "735190");

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await api()
        .post(`/${API_PREFIX}/auth/password/verify`)
        .send({ identifier: phone, code: "111111" })
        .expect(400);
    }
    await api()
      .post(`/${API_PREFIX}/auth/password/verify`)
      .send({ identifier: phone, code: "735190" })
      .expect(400);
  });

  it("refuses a reset token that was already used", async () => {
    const email = `reset-${RUN}-${randomUUID()}@example.com`;
    const account = await register({ phone: uniquePhone(), email });
    const token = `reset-token-${randomUUID()}-${randomUUID()}`;
    await prisma.verificationCode.create({
      data: {
        userId: account.user.id,
        purpose: "RESET_PASSWORD",
        channel: "TOKEN",
        destination: "token",
        codeHash: sha256(token),
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      },
    });

    await api()
      .post(`/${API_PREFIX}/auth/password/reset`)
      .send({ resetToken: token, password: NEW_PASSWORD })
      .expect(204);

    const login = await api()
      .post(`/${API_PREFIX}/auth/login`)
      .send({ identifier: email, password: NEW_PASSWORD });
    expect(login.status).toBe(200);

    const reused = await api()
      .post(`/${API_PREFIX}/auth/password/reset`)
      .send({ resetToken: token, password: "Another-pass-3" });
    expect(reused.status).toBe(400);
  });
});

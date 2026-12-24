import { randomBytes } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from "@nestjs/common";
import type { User } from "@jewellery/database";

import { INTEGRATIONS } from "../../config/config.module";
import type { Integrations } from "../../config/integrations";
import { toPublicUser, UsersService, type PublicUser } from "../users/users.service";
import { MessagingService } from "../messaging/messaging.service";
import { hashPassword, verifyPassword } from "./password";
import { normalisePhone } from "./phone";
import { TokenService, type ClientMeta } from "./token.service";
import { RESET_TOKEN_TTL_MS, VerificationService } from "./verification.service";
import type { LoginDto, RegisterDto } from "./dto/auth.dto";

export interface AuthSession {
  accessToken: string;
  tokenType: "Bearer";
  expiresIn: number;
  user: PublicUser;
  /** Returned to the controller, which sends it as an HttpOnly cookie. It never appears in the JSON body. */
  refreshToken: string;
}

const INVALID_CREDENTIALS = "Invalid email or password";
const CODE_SENT_MESSAGE = "If an account matches, we have sent a code.";

/**
 * Where a reset code goes, following what the person typed: an email when the identifier has an @, otherwise
 * the mobile number. The code only ever goes to the account's own address or number.
 */
function resetTarget(
  user: { email: string | null; phone: string | null },
  identifier: string,
): { channel: "SMS" | "EMAIL"; destination: string } | null {
  if (identifier.includes("@")) {
    return user.email ? { channel: "EMAIL", destination: user.email } : null;
  }
  return user.phone ? { channel: "SMS", destination: user.phone } : null;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  // Hash of a random value, computed once. Used to spend the same CPU time on unknown
  // accounts as on real ones, so response timing does not reveal which accounts exist.
  private readonly unknownUserHash = hashPassword(randomBytes(24).toString("hex"));

  constructor(
    private readonly users: UsersService,
    private readonly tokens: TokenService,
    private readonly verification: VerificationService,
    private readonly messaging: MessagingService,
    @Inject(INTEGRATIONS) private readonly integrations: Integrations,
  ) {}

  /**
   * Creates the account and signs it in. The mobile number is required and gets a one-time code. The
   * email is optional; when given, it gets a verification link.
   */
  async register(dto: RegisterDto, meta: ClientMeta): Promise<AuthSession> {
    const phone = normalisePhone(dto.phone);
    if (!phone) {
      throw new BadRequestException("Enter a valid 10-digit mobile number");
    }
    const email = dto.email ?? null;

    if (await this.users.findByPhone(phone)) {
      throw new ConflictException("An account with this mobile number already exists");
    }
    if (email && (await this.users.findByEmail(email))) {
      throw new ConflictException("An account with this email already exists");
    }

    let user: User;
    try {
      user = await this.users.create({
        email: email ?? undefined,
        passwordHash: await hashPassword(dto.password),
        firstName: dto.firstName,
        lastName: dto.lastName,
        phone,
      });
    } catch (error) {
      // Two concurrent registrations can pass the checks above. The unique indexes decide the winner.
      if (UsersService.isUniqueViolation(error)) {
        throw new ConflictException(
          UsersService.uniqueViolationField(error) === "phone"
            ? "An account with this mobile number already exists"
            : "An account with this email already exists",
        );
      }
      throw error;
    }

    const session = await this.startSession(user, meta);
    // The account exists either way; a failed send is retried from the verification screen.
    await this.bestEffort("phone code", () =>
      this.verification.sendSmsCode(phone, "VERIFY_PHONE", user.id),
    );
    if (email) {
      await this.bestEffort("verification email", () => this.sendVerificationEmail(user.id, email));
    }
    return session;
  }

  async login(dto: LoginDto, meta: ClientMeta): Promise<AuthSession> {
    const identifier = (dto.identifier ?? dto.email ?? "").trim();
    if (!identifier) {
      throw new BadRequestException("Enter your mobile number or email");
    }
    const user = await this.findByIdentifier(identifier);

    if (!user || !user.isActive) {
      await verifyPassword(await this.unknownUserHash, dto.password);
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    const passwordMatches = await verifyPassword(user.passwordHash, dto.password);
    if (!passwordMatches) {
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    await this.users.recordLogin(user.id);
    return this.startSession(user, meta);
  }

  /** Checks the one-time code sent to the account's mobile number. */
  async verifyPhone(userId: string, code: string): Promise<PublicUser> {
    const user = await this.requireUser(userId);
    if (!user.phone) {
      throw new BadRequestException("Add a mobile number to your account first");
    }
    if (user.phoneVerifiedAt) {
      return toPublicUser(user);
    }
    if (!(await this.verification.checkSmsCode(user.phone, "VERIFY_PHONE", code))) {
      throw new BadRequestException("The code is incorrect or has expired");
    }
    await this.users.markPhoneVerified(user.id);
    return toPublicUser({ ...user, phoneVerifiedAt: new Date() });
  }

  /**
   * Adds or replaces the mobile number on an account that does not have one yet, then sends a code to it.
   * Used by accounts created before the number was required.
   */
  async setPhone(userId: string, phoneInput: string): Promise<PublicUser> {
    const phone = normalisePhone(phoneInput);
    if (!phone) {
      throw new BadRequestException("Enter a valid 10-digit mobile number");
    }
    const user = await this.requireUser(userId);
    if (user.phone === phone && user.phoneVerifiedAt) {
      return toPublicUser(user);
    }
    const taken = await this.users.findByPhone(phone);
    if (taken && taken.id !== userId) {
      throw new ConflictException("An account with this mobile number already exists");
    }
    try {
      await this.users.setPhone(userId, phone);
    } catch (error) {
      if (UsersService.isUniqueViolation(error)) {
        throw new ConflictException("An account with this mobile number already exists");
      }
      throw error;
    }
    await this.verification.sendSmsCode(phone, "VERIFY_PHONE", userId);
    return toPublicUser({ ...user, phone, phoneVerifiedAt: null });
  }

  async resendPhoneCode(userId: string): Promise<void> {
    const user = await this.requireUser(userId);
    if (!user.phone) {
      throw new BadRequestException("Add a mobile number to your account first");
    }
    if (user.phoneVerifiedAt) return;
    await this.verification.sendSmsCode(user.phone, "VERIFY_PHONE", user.id);
  }

  async requestEmailVerification(userId: string): Promise<void> {
    const user = await this.requireUser(userId);
    if (!user.email) {
      throw new BadRequestException("Add an email address to your account first");
    }
    if (user.emailVerifiedAt) return;
    await this.sendVerificationEmail(user.id, user.email);
  }

  /** Confirms an email from its link. The link works once. */
  async confirmEmail(token: string): Promise<void> {
    const used = await this.verification.consumeLink(token, "VERIFY_EMAIL");
    if (!used) {
      throw new BadRequestException("This link is invalid or has expired");
    }
    await this.users.markEmailVerified(used.userId);
  }

  /**
   * Step 1 of a password reset. Sends a six-digit code to the channel the identifier points at: an email
   * when it contains an @, otherwise the account's mobile number. The answer is the same whether or not an
   * account matches, so the form cannot be used to find out which mobile numbers or emails are registered.
   */
  async requestPasswordReset(identifier: string): Promise<{ message: string }> {
    const user = await this.findByIdentifier(identifier.trim());
    if (user?.isActive) {
      const target = resetTarget(user, identifier.trim());
      if (target) {
        await this.bestEffort("reset code", () =>
          this.verification.sendCode(target.channel, target.destination, "RESET_PASSWORD", user.id),
        );
      }
    }
    return { message: CODE_SENT_MESSAGE };
  }

  /**
   * Step 2 of a password reset. Checks the code and, when it is right, returns a single-use token that is
   * the only thing allowed to set a new password (step 3). Every failure gives the same answer.
   */
  async verifyResetCode(
    identifier: string,
    code: string,
  ): Promise<{ resetToken: string; expiresIn: number }> {
    const user = await this.findByIdentifier(identifier.trim());
    const target = user?.isActive ? resetTarget(user, identifier.trim()) : null;
    if (
      !user ||
      !target ||
      !(await this.verification.checkCode(
        target.channel,
        target.destination,
        "RESET_PASSWORD",
        code,
      ))
    ) {
      throw new BadRequestException("The code is incorrect or has expired");
    }
    // Checking the code proves the person controls that channel, so it counts as verified.
    if (target.channel === "SMS") {
      await this.users.markPhoneVerified(user.id);
    } else {
      await this.users.markEmailVerified(user.id);
    }
    const { token, expiresAt } = await this.verification.issueToken(
      user.id,
      "RESET_PASSWORD",
      RESET_TOKEN_TTL_MS,
    );
    return {
      resetToken: token,
      expiresIn: Math.max(0, Math.round((expiresAt.getTime() - Date.now()) / 1000)),
    };
  }

  /**
   * Step 3 of a password reset. Sets the new password, signs out every session on the account, and emails
   * the account owner that the password changed, so a hijacked reset is noticed.
   */
  async resetPasswordWithToken(token: string, password: string): Promise<void> {
    const used = await this.verification.consumeToken(token, "RESET_PASSWORD");
    if (!used) {
      throw new BadRequestException("This reset link is invalid or has expired. Start again.");
    }
    await this.applyNewPassword(used.userId, password);
    const user = await this.users.findActiveById(used.userId);
    if (user?.email) {
      await this.bestEffort("password changed email", () =>
        this.messaging.sendEmail(
          user.email as string,
          "Your VRINOOR password was changed",
          "Your VRINOOR password was just changed, and every signed-in session was ended.\n\nIf this was not you, reset your password right away and contact us.",
        ),
      );
    }
  }

  /** Exchanges a refresh token for a new access token and a rotated refresh token. */
  async refresh(rawRefreshToken: string, meta: ClientMeta): Promise<AuthSession> {
    const rotated = await this.tokens.rotateRefreshToken(rawRefreshToken, meta);
    const user = await this.users.findActiveById(rotated.userId);
    if (!user) {
      throw new UnauthorizedException("Account is not available");
    }

    const accessToken = await this.tokens.signAccessToken(user.id, user.role);
    return {
      accessToken,
      tokenType: "Bearer",
      expiresIn: this.tokens.accessTokenTtlSeconds,
      user: toPublicUser(user),
      refreshToken: rotated.rawToken,
    };
  }

  /** Revokes the presented refresh token. Safe to call without a token or with an unknown one. */
  async logout(rawRefreshToken: string | undefined): Promise<void> {
    if (rawRefreshToken) {
      await this.tokens.revokeRefreshToken(rawRefreshToken);
    }
  }

  private async sendVerificationEmail(userId: string, email: string): Promise<void> {
    const token = await this.verification.createLink(userId, "VERIFY_EMAIL", email);
    await this.messaging.sendEmail(
      email,
      "Verify your VRINOOR email",
      `Confirm this email address by opening the link below. It works once and expires in one hour:\n\n${this.integrations.webAppUrl}/verify-email?token=${token}`,
    );
  }

  private async applyNewPassword(userId: string, password: string): Promise<void> {
    await this.users.setPassword(userId, await hashPassword(password));
    await this.tokens.revokeAllForUser(userId);
  }

  /** An email when the identifier has an @, otherwise a mobile number. */
  private findByIdentifier(identifier: string): Promise<User | null> {
    if (identifier.includes("@")) {
      return this.users.findByEmail(identifier.toLowerCase());
    }
    const phone = normalisePhone(identifier);
    return phone ? this.users.findByPhone(phone) : Promise.resolve(null);
  }

  private async requireUser(userId: string): Promise<User> {
    const user = await this.users.findActiveById(userId);
    if (!user) {
      throw new UnauthorizedException("Account is not available");
    }
    return user;
  }

  /** Runs a side effect (an SMS or email) without failing the request that caused it. */
  private async bestEffort(label: string, work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      this.logger.warn(
        `Could not send ${label}: ${error instanceof Error ? error.message : "unknown error"}`,
      );
    }
  }

  private async startSession(user: User, meta: ClientMeta): Promise<AuthSession> {
    const [accessToken, refreshToken] = await Promise.all([
      this.tokens.signAccessToken(user.id, user.role),
      this.tokens.createRefreshToken(user.id, meta),
    ]);

    return {
      accessToken,
      tokenType: "Bearer",
      expiresIn: this.tokens.accessTokenTtlSeconds,
      user: toPublicUser(user),
      refreshToken,
    };
  }
}

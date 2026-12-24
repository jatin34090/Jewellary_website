import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { SkipThrottle, Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";

import { CurrentUser, Public } from "../../common/auth/auth.decorators";
import type { AuthenticatedUser } from "../../common/auth/authenticated-user";
import { ENV } from "../../config/config.module";
import type { Env } from "../../config/env";
import type { PublicUser } from "../users/users.service";
import { AuthService, type AuthSession } from "./auth.service";
import {
  AuthResponseDto,
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  ResetTokenResponseDto,
  SetPhoneDto,
  VerifyEmailDto,
  VerifyPhoneDto,
  VerifyResetCodeDto,
} from "./dto/auth.dto";
import type { ClientMeta } from "./token.service";

export const REFRESH_COOKIE = "refresh_token";
/** The refresh cookie is only sent to auth routes, never to the rest of the API. */
const REFRESH_COOKIE_PATH = "/api/v1/auth";

@ApiTags("Auth")
@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Public()
  @Post("register")
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: "Create a customer account and sign in" })
  @ApiCreatedResponse({ type: AuthResponseDto })
  @ApiConflictResponse({ description: "Email already registered" })
  @ApiTooManyRequestsResponse({ description: "Rate limit exceeded" })
  async register(
    @Body() dto: RegisterDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponseDto> {
    const session = await this.auth.register(dto, clientMeta(req));
    return this.respondWithSession(session, res);
  }

  @Public()
  @Post("login")
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: "Sign in with mobile number or email, and password" })
  @ApiOkResponse({ type: AuthResponseDto })
  @ApiUnauthorizedResponse({ description: "Invalid email or password" })
  @ApiTooManyRequestsResponse({ description: "Rate limit exceeded" })
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponseDto> {
    const session = await this.auth.login(dto, clientMeta(req));
    return this.respondWithSession(session, res);
  }

  /** Adds a mobile number to an account that has none, and texts it a code. */
  @Post("phone")
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: "Add a mobile number to the account and send it a code" })
  @ApiOkResponse({ description: "The updated account" })
  @ApiConflictResponse({ description: "The number belongs to another account" })
  setPhone(@Body() dto: SetPhoneDto, @CurrentUser() user: AuthenticatedUser): Promise<PublicUser> {
    return this.auth.setPhone(user.id, dto.phone);
  }

  /** Confirms the mobile number with the six-digit code sent by SMS. */
  @Post("phone/verify")
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: "Confirm the account's mobile number with the SMS code" })
  @ApiOkResponse({ description: "The updated account" })
  @ApiBadRequestResponse({ description: "The code is wrong, expired or used up" })
  verifyPhone(
    @Body() dto: VerifyPhoneDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PublicUser> {
    return this.auth.verifyPhone(user.id, dto.code);
  }

  @Post("phone/resend")
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @ApiOperation({ summary: "Send a new SMS code (at most one a minute)" })
  resendPhoneCode(@CurrentUser() user: AuthenticatedUser): Promise<void> {
    return this.auth.resendPhoneCode(user.id);
  }

  @Post("email/verification")
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @ApiOperation({ summary: "Email the account a verification link" })
  requestEmailVerification(@CurrentUser() user: AuthenticatedUser): Promise<void> {
    return this.auth.requestEmailVerification(user.id);
  }

  @Public()
  @Post("email/verify")
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: "Confirm an email address from its link" })
  @ApiBadRequestResponse({ description: "The link is invalid, used or expired" })
  confirmEmail(@Body() dto: VerifyEmailDto): Promise<void> {
    return this.auth.confirmEmail(dto.token);
  }

  @Public()
  @Post("password/forgot")
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary:
      "Step 1: send a reset code by email or SMS, following the identifier. Same answer for every input.",
  })
  @ApiTooManyRequestsResponse({ description: "Rate limit exceeded" })
  forgotPassword(@Body() dto: ForgotPasswordDto): Promise<{ message: string }> {
    return this.auth.requestPasswordReset(dto.identifier);
  }

  @Public()
  @Post("password/verify")
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: "Step 2: check the reset code and get a single-use reset token" })
  @ApiOkResponse({ type: ResetTokenResponseDto })
  @ApiBadRequestResponse({ description: "The code is wrong, expired or used up" })
  @ApiTooManyRequestsResponse({ description: "Rate limit exceeded" })
  verifyResetCode(@Body() dto: VerifyResetCodeDto): Promise<ResetTokenResponseDto> {
    return this.auth.verifyResetCode(dto.identifier, dto.code);
  }

  @Public()
  @Post("password/reset")
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: "Step 3: set the new password with the reset token. Works once." })
  @ApiBadRequestResponse({ description: "The reset token is invalid, used or expired" })
  resetPassword(@Body() dto: ResetPasswordDto): Promise<void> {
    return this.auth.resetPasswordWithToken(dto.resetToken, dto.password);
  }

  @Public()
  @Post("refresh")
  @HttpCode(HttpStatus.OK)
  @SkipThrottle({ default: true })
  @ApiOperation({
    summary: "Issue a new access token using the refresh cookie (rotates the refresh token)",
  })
  @ApiCookieAuth(REFRESH_COOKIE)
  @ApiOkResponse({ type: AuthResponseDto })
  @ApiUnauthorizedResponse({ description: "Refresh session is missing, expired or revoked" })
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponseDto> {
    const raw = readRefreshCookie(req);
    if (!raw) {
      throw new UnauthorizedException("Session is invalid. Please sign in again.");
    }
    const session = await this.auth.refresh(raw, clientMeta(req));
    return this.respondWithSession(session, res);
  }

  @Public()
  @Post("logout")
  @HttpCode(HttpStatus.NO_CONTENT)
  @SkipThrottle({ default: true })
  @ApiOperation({ summary: "Revoke the current refresh session and clear the cookie" })
  @ApiCookieAuth(REFRESH_COOKIE)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(readRefreshCookie(req));
    res.clearCookie(REFRESH_COOKIE, this.refreshCookieOptions());
  }

  private respondWithSession(session: AuthSession, res: Response): AuthResponseDto {
    res.cookie(REFRESH_COOKIE, session.refreshToken, {
      ...this.refreshCookieOptions(),
      maxAge: this.env.refreshTokenTtlDays * 24 * 60 * 60 * 1000,
    });
    return {
      accessToken: session.accessToken,
      tokenType: session.tokenType,
      expiresIn: session.expiresIn,
      user: session.user,
    };
  }

  private refreshCookieOptions() {
    return {
      httpOnly: true,
      secure: this.env.cookieSecure,
      sameSite: "strict" as const,
      path: REFRESH_COOKIE_PATH,
    };
  }
}

function clientMeta(req: Request): ClientMeta {
  return {
    userAgent: req.headers["user-agent"],
    ipAddress: req.ip,
  };
}

function readRefreshCookie(req: Request): string | undefined {
  const value = (req.cookies as Record<string, unknown> | undefined)?.[REFRESH_COOKIE];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

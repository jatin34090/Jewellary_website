"use client";

import {
  authorizedRequest,
  publicPost,
  updateSessionUser,
  type SessionUser,
} from "@/lib/session/session";

/** Adds a mobile number to an account that has none, and texts it a code. */
export async function setPhone(phone: string): Promise<void> {
  const user = await authorizedRequest<SessionUser>("/auth/phone", {
    method: "POST",
    body: { phone },
  });
  updateSessionUser(user);
}

/** Confirms the signed-in account's mobile number with the SMS code. */
export async function verifyPhone(code: string): Promise<void> {
  const user = await authorizedRequest<SessionUser>("/auth/phone/verify", {
    method: "POST",
    body: { code },
  });
  updateSessionUser(user);
}

export async function resendPhoneCode(): Promise<void> {
  await authorizedRequest("/auth/phone/resend", { method: "POST" });
}

export async function requestEmailVerification(): Promise<void> {
  await authorizedRequest("/auth/email/verification", { method: "POST" });
}

export function confirmEmail(token: string): Promise<void> {
  return publicPost("/auth/email/verify", { token });
}

/** Step 1: sends a reset code by email or SMS, following the identifier. The answer never says whether it matched. */
export function forgotPassword(identifier: string): Promise<{ message: string }> {
  return publicPost<{ message: string }>("/auth/password/forgot", { identifier });
}

/** Step 2: checks the code. Returns a single-use reset token for step 3. */
export function verifyResetCode(
  identifier: string,
  code: string,
): Promise<{ resetToken: string; expiresIn: number }> {
  return publicPost<{ resetToken: string; expiresIn: number }>("/auth/password/verify", {
    identifier,
    code,
  });
}

/** Step 3: sets the new password. The token works once. */
export function resetPassword(resetToken: string, password: string): Promise<void> {
  return publicPost("/auth/password/reset", { resetToken, password });
}

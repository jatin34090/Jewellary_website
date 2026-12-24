"use client";

/**
 * Holds the state of a password reset between its three screens. It lives in sessionStorage, so it is gone
 * when the tab closes, and it never goes into a URL. Read it on the client only.
 */

const IDENTIFIER_KEY = "vrinoor.reset.identifier";
const TOKEN_KEY = "vrinoor.reset.token";

export function setResetIdentifier(identifier: string): void {
  window.sessionStorage.setItem(IDENTIFIER_KEY, identifier);
}

export function getResetIdentifier(): string | null {
  return window.sessionStorage.getItem(IDENTIFIER_KEY);
}

export function setResetToken(token: string): void {
  window.sessionStorage.setItem(TOKEN_KEY, token);
}

/** Returns the reset token without removing it. It is cleared only once a password is set, or the reset fails. */
export function getResetToken(): string | null {
  return window.sessionStorage.getItem(TOKEN_KEY);
}

export function clearResetState(): void {
  window.sessionStorage.removeItem(IDENTIFIER_KEY);
  window.sessionStorage.removeItem(TOKEN_KEY);
}

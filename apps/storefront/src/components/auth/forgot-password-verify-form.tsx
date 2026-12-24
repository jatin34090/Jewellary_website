"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type SyntheticEvent } from "react";

import { ApiError } from "@/lib/api/errors";
import { forgotPassword, verifyResetCode } from "@/lib/auth/account-actions";
import { clearResetState, getResetIdentifier, setResetToken } from "@/lib/auth/reset-session";
import { Button, Field, Notice, TextInput } from "@/components/ui/form";

/** Seconds before a new code can be asked for. The server enforces the same minute. */
const RESEND_SECONDS = 60;

/** Step 2 of 3: the person enters the code. A correct code moves them on to the new password. */
export function ForgotPasswordVerifyForm() {
  const router = useRouter();
  // undefined while the identifier is read from sessionStorage on the client.
  const [identifier, setIdentifier] = useState<string | null | undefined>(undefined);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    const stored = getResetIdentifier();
    setIdentifier(stored);
    if (!stored) router.replace("/forgot-password");
  }, [router]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => {
      setCooldown((value) => value - 1);
    }, 1000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [cooldown]);

  const submit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!identifier) return;
    if (!/^\d{6}$/.test(code)) {
      setError("Enter the 6-digit code.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await verifyResetCode(identifier, code);
      setResetToken(result.resetToken);
      router.push("/reset-password");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "We could not check the code. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    if (!identifier) return;
    setError(null);
    try {
      await forgotPassword(identifier);
      setNotice("If the account matches, we have sent a new code.");
      setCooldown(RESEND_SECONDS);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "We could not send a new code. Try again.");
    }
  };

  if (identifier === undefined || !identifier) {
    return <div className="mx-auto w-full max-w-md px-4 py-16 sm:px-0" />;
  }

  return (
    <div className="mx-auto w-full max-w-md px-4 py-16 sm:px-0">
      <h1 className="font-serif text-3xl text-brown">Enter your code</h1>
      <form onSubmit={(event) => void submit(event)} noValidate className="mt-8 grid gap-5">
        <p className="text-sm text-muted">
          If an account matches, we sent a 6-digit code to the mobile number or email you entered.
          It expires in 10 minutes.
        </p>
        {notice ? <Notice tone="info">{notice}</Notice> : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
        <Field label="6-digit code" htmlFor="reset-code">
          <TextInput
            id="reset-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => {
              setCode(e.target.value.replace(/\D/g, ""));
            }}
          />
        </Field>
        <Button type="submit" disabled={busy} className="w-full py-3.5">
          {busy ? "Checking…" : "Continue"}
        </Button>
      </form>
      <div className="mt-6 flex flex-col items-center gap-3 text-sm">
        <button
          type="button"
          onClick={() => void resend()}
          disabled={cooldown > 0}
          className="text-brown underline underline-offset-4 disabled:text-muted disabled:no-underline"
        >
          {cooldown > 0 ? `Send a new code in ${cooldown}s` : "Send a new code"}
        </button>
        <Link
          href="/forgot-password"
          onClick={() => {
            clearResetState();
          }}
          className="text-muted underline underline-offset-4"
        >
          Use a different mobile number or email
        </Link>
      </div>
    </div>
  );
}

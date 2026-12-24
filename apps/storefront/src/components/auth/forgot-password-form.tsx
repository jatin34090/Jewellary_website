"use client";

import { useRouter } from "next/navigation";
import { useState, type SyntheticEvent } from "react";

import { ApiError } from "@/lib/api/errors";
import { forgotPassword } from "@/lib/auth/account-actions";
import { setResetIdentifier } from "@/lib/auth/reset-session";
import Link from "next/link";
import { Button, Field, Notice, TextInput } from "@/components/ui/form";

/** Step 1 of 3: asks for the mobile number or email, then sends a code to it. */
export function ForgotPasswordForm() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = identifier.trim();
    if (!value) {
      setError("Enter your mobile number or email.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await forgotPassword(value);
      // The answer is the same for every input, so the code screen opens either way.
      setResetIdentifier(value);
      router.push("/forgot-password/verify");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "We could not send a code. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-md px-4 py-16 sm:px-0">
      <h1 className="font-serif text-3xl text-brown">Forgot your password?</h1>
      <form onSubmit={(event) => void submit(event)} noValidate className="mt-8 grid gap-5">
        <p className="text-sm text-muted">
          Enter the mobile number or email on your account. We will send a 6-digit code to it.
        </p>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <Field label="Mobile number or email" htmlFor="forgot-identifier">
          <TextInput
            id="forgot-identifier"
            autoComplete="username"
            value={identifier}
            onChange={(e) => {
              setIdentifier(e.target.value);
            }}
          />
        </Field>
        <Button type="submit" disabled={busy} className="w-full py-3.5">
          {busy ? "Sending…" : "Send code"}
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted">
        Remembered it?{" "}
        <Link href="/login" className="text-brown underline underline-offset-4">
          Sign in
        </Link>
      </p>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type SyntheticEvent } from "react";

import { ApiError } from "@/lib/api/errors";
import { resetPassword } from "@/lib/auth/account-actions";
import { clearResetState, getResetToken } from "@/lib/auth/reset-session";
import { Button, Notice } from "@/components/ui/form";
import { NewPasswordField, passwordProblem } from "./password-fields";

/** Step 3 of 3: sets the new password. It needs the token from step 2, which works once. */
export function ResetPasswordForm() {
  const router = useRouter();
  // undefined while the token is read from sessionStorage on the client.
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const stored = getResetToken();
    setToken(stored);
    // No verified code means this screen must not open: send the person back to the start.
    if (!stored) router.replace("/forgot-password");
  }, [router]);

  const submit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const found = passwordProblem(password);
    setProblem(found ?? undefined);
    if (found || !token) return;
    setBusy(true);
    setError(null);
    try {
      await resetPassword(token, password);
      clearResetState();
      setDone(true);
    } catch (err) {
      // A rejected token cannot be used again, so drop it and make the person start over.
      if (err instanceof ApiError) clearResetState();
      setError(
        err instanceof ApiError ? err.message : "We could not reset your password. Try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-md px-4 py-16 sm:px-0">
      <h1 className="font-serif text-3xl text-brown">Choose a new password</h1>
      {token === undefined ? null : done ? (
        <div className="mt-8 grid gap-5">
          <Notice tone="success">Your password is changed. Sign in with the new one.</Notice>
          <Link href="/login" className="text-sm text-brown underline underline-offset-4">
            Sign in
          </Link>
        </div>
      ) : !token ? (
        <div className="mt-8 grid gap-5">
          <Notice tone="error">
            This page needs a verified code first. Start the reset again.
          </Notice>
          <Link href="/forgot-password" className="text-sm text-brown underline underline-offset-4">
            Forgot password
          </Link>
        </div>
      ) : (
        <form onSubmit={(event) => void submit(event)} noValidate className="mt-8 grid gap-5">
          {error ? (
            <Notice tone="error">
              {error}{" "}
              <Link href="/forgot-password" className="underline underline-offset-4">
                Start again
              </Link>
            </Notice>
          ) : null}
          <NewPasswordField value={password} onChange={setPassword} error={problem} />
          <Button type="submit" disabled={busy} className="w-full py-3.5">
            {busy ? "Saving…" : "Save new password"}
          </Button>
        </form>
      )}
    </div>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { ApiError } from "@/lib/api/errors";
import { confirmEmail } from "@/lib/auth/account-actions";
import { Notice } from "@/components/ui/form";

/** Confirms the email from its link. Runs once per visit. */
export function VerifyEmailView({ token }: { token: string }) {
  const [state, setState] = useState<"checking" | "done" | "failed">("checking");
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setState("failed");
      setMessage("This link is incomplete. Open the link from your email again.");
      return;
    }
    let active = true;
    confirmEmail(token)
      .then(() => {
        if (active) setState("done");
      })
      .catch((err: unknown) => {
        if (!active) return;
        setState("failed");
        setMessage(
          err instanceof ApiError ? err.message : "We could not confirm this email right now.",
        );
      });
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <div className="mx-auto w-full max-w-md px-4 py-16 sm:px-0">
      <h1 className="font-serif text-3xl text-brown">Confirm your email</h1>
      <div className="mt-8 grid gap-5">
        {state === "checking" ? <p className="text-sm text-muted">Confirming…</p> : null}
        {state === "done" ? (
          <Notice tone="success">Your email address is confirmed. Thank you.</Notice>
        ) : null}
        {state === "failed" && message ? <Notice tone="error">{message}</Notice> : null}
        <Link href="/account" className="text-sm text-brown underline underline-offset-4">
          Go to your account
        </Link>
      </div>
    </div>
  );
}

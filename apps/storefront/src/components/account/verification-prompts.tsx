"use client";

import { useState, type SyntheticEvent } from "react";

import { ApiError } from "@/lib/api/errors";
import {
  requestEmailVerification,
  resendPhoneCode,
  setPhone,
  verifyPhone,
} from "@/lib/auth/account-actions";
import { Button, Notice, TextInput } from "@/components/ui/form";
import type { SessionUser } from "@/lib/session/session";

/** Asks for the mobile code and the email link until the account has both verified. */
export function VerificationPrompts({ user }: { user: SessionUser }) {
  if (user.phone && user.phoneVerified && (!user.email || user.emailVerified)) return null;

  return (
    <section
      aria-labelledby="verify-heading"
      className="grid gap-4 rounded-md border border-line bg-white p-6"
    >
      <h2 id="verify-heading" className="font-serif text-xl text-brown">
        Confirm your account
      </h2>
      {!user.phone ? <PhoneAddForm /> : null}
      {user.phone && !user.phoneVerified ? <PhoneCodeForm /> : null}
      {user.email && !user.emailVerified ? <EmailLinkRequest email={user.email} /> : null}
    </section>
  );
}

/** For accounts created before the mobile number was required. */
function PhoneAddForm() {
  const [phone, setPhoneValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "error" | "info"; text: string } | null>(null);

  const submit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      await setPhone(phone.trim());
    } catch (err) {
      setNotice({
        tone: "error",
        text: err instanceof ApiError ? err.message : "We could not save your mobile number.",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="grid gap-3">
      <p className="text-sm text-brown-soft">
        Add your mobile number. We text a code to confirm it.
      </p>
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      <div className="flex flex-wrap items-center gap-3">
        <TextInput
          aria-label="Mobile number"
          type="tel"
          autoComplete="tel"
          placeholder="+91 98765 43210"
          value={phone}
          onChange={(e) => {
            setPhoneValue(e.target.value);
          }}
          className="w-64"
        />
        <Button type="submit" disabled={busy || phone.trim().length < 10}>
          Send code
        </Button>
      </div>
    </form>
  );
}

function PhoneCodeForm() {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "error" | "info" | "success"; text: string } | null>(
    null,
  );

  const submit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      await verifyPhone(code.trim());
      setNotice({ tone: "success", text: "Your mobile number is confirmed." });
    } catch (err) {
      setNotice({
        tone: "error",
        text: err instanceof ApiError ? err.message : "We could not check the code.",
      });
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setNotice(null);
    try {
      await resendPhoneCode();
      setNotice({ tone: "info", text: "We sent a new code by text message." });
    } catch (err) {
      setNotice({
        tone: "error",
        text: err instanceof ApiError ? err.message : "We could not send a code right now.",
      });
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="grid gap-3">
      <p className="text-sm text-brown-soft">
        Enter the 6-digit code we texted to your mobile number.
      </p>
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      <div className="flex flex-wrap items-center gap-3">
        <TextInput
          aria-label="6-digit code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(e) => {
            setCode(e.target.value.replace(/\D/g, ""));
          }}
          className="w-36"
        />
        <Button type="submit" disabled={busy || code.length !== 6}>
          Confirm
        </Button>
        <Button variant="secondary" onClick={() => void resend()} type="button">
          Send a new code
        </Button>
      </div>
    </form>
  );
}

function EmailLinkRequest({ email }: { email: string }) {
  const [notice, setNotice] = useState<{ tone: "error" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setBusy(true);
    setNotice(null);
    try {
      await requestEmailVerification();
      setNotice({ tone: "info", text: `We sent a confirmation link to ${email}.` });
    } catch (err) {
      setNotice({
        tone: "error",
        text: err instanceof ApiError ? err.message : "We could not send the link right now.",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-3">
      <p className="text-sm text-brown-soft">Confirm {email} to receive order updates by email.</p>
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      <div>
        <Button variant="secondary" onClick={() => void send()} disabled={busy} type="button">
          Email me a confirmation link
        </Button>
      </div>
    </div>
  );
}

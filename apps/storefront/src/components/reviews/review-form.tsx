"use client";

import Link from "next/link";
import { useState, useSyncExternalStore, type SyntheticEvent } from "react";

import { ApiError } from "@/lib/api/errors";
import {
  authorizedRequest,
  getSessionSnapshot,
  getServerSessionSnapshot,
  subscribeSession,
} from "@/lib/session/session";

export function ReviewForm({
  productSlug,
  productName,
}: {
  productSlug: string;
  productName: string;
}) {
  const session = useSyncExternalStore(
    subscribeSession,
    getSessionSnapshot,
    getServerSessionSnapshot,
  );
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(5);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  if (session.status === "loading") return null;

  if (session.status !== "authenticated") {
    return (
      <p className="text-sm text-brown-soft">
        <Link
          href="/account"
          className="text-brown underline underline-offset-4 hover:text-gold-deep"
        >
          Sign in
        </Link>{" "}
        to write a review.
      </p>
    );
  }

  const submit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await authorizedRequest(`/products/${productSlug}/reviews`, {
        method: "POST",
        body: { rating, title: title.trim() || undefined, body: body.trim() || undefined },
      });
      setMessage({
        tone: "ok",
        text: "Thank you. Your review will appear once it has been approved.",
      });
      setTitle("");
      setBody("");
      setOpen(false);
    } catch (error) {
      setMessage({
        tone: "error",
        text:
          error instanceof ApiError
            ? error.message
            : "We could not save your review. Please try again.",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="w-full sm:w-auto">
      {message ? (
        <p
          role="status"
          className={`mb-4 text-sm ${message.tone === "ok" ? "text-brown-soft" : "text-gold-deep"}`}
        >
          {message.text}
        </p>
      ) : null}
      {!open ? (
        <button
          type="button"
          onClick={() => {
            setOpen(true);
          }}
          className="border border-brown/30 px-5 py-3 text-[13px] tracking-[0.15em] text-brown uppercase transition-colors hover:border-brown"
        >
          Write a review
        </button>
      ) : (
        <form
          onSubmit={(event) => {
            void submit(event);
          }}
          className="flex w-full max-w-md flex-col gap-4 border border-line bg-white p-6"
        >
          <label className="flex flex-col gap-1.5 text-xs tracking-wide text-brown-soft uppercase">
            Rating for {productName}
            <select
              value={rating}
              onChange={(event) => {
                setRating(Number(event.target.value));
              }}
              className="border border-line bg-white px-3 py-2.5 text-sm text-brown normal-case focus:border-gold focus:outline-none"
            >
              {[5, 4, 3, 2, 1].map((value) => (
                <option key={value} value={value}>
                  {value} {value === 1 ? "star" : "stars"}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-xs tracking-wide text-brown-soft uppercase">
            Title (optional)
            <input
              value={title}
              maxLength={150}
              onChange={(event) => {
                setTitle(event.target.value);
              }}
              className="border border-line bg-white px-3 py-2.5 text-sm text-brown normal-case focus:border-gold focus:outline-none"
            />
          </label>
          <label className="flex flex-col gap-1.5 text-xs tracking-wide text-brown-soft uppercase">
            Your review (optional)
            <textarea
              value={body}
              maxLength={2000}
              rows={4}
              onChange={(event) => {
                setBody(event.target.value);
              }}
              className="border border-line bg-white px-3 py-2.5 text-sm text-brown normal-case focus:border-gold focus:outline-none"
            />
          </label>
          <div className="flex gap-3">
            <button
              type="submit"
              disabled={busy}
              className="flex-1 bg-brown px-5 py-3 text-[13px] tracking-[0.15em] text-cream uppercase transition-colors hover:bg-brown-soft disabled:opacity-50"
            >
              {busy ? "Sending…" : "Submit review"}
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
              }}
              className="border border-brown/30 px-5 py-3 text-[13px] tracking-[0.15em] text-brown uppercase"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

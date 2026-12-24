"use client";

import { useEffect, useState } from "react";

import { Notice } from "@/components/ui/form";
import { ApiError } from "@/lib/api/errors";
import { formatDate } from "@/lib/orders/labels";
import { authorizedRequest } from "@/lib/session/session";

interface ModerationReview {
  id: string;
  productName: string;
  productSlug: string;
  authorName: string;
  rating: number;
  title: string | null;
  body: string | null;
  isApproved: boolean;
  createdAt: string;
}

type Tab = "pending" | "approved";

/** Approve reviews to publish them, or hide a published review. */
export default function AdminReviewsPage() {
  const [tab, setTab] = useState<Tab>("pending");
  const [reviews, setReviews] = useState<ModerationReview[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setReviews(null);
    authorizedRequest<ModerationReview[]>(`/admin/reviews?status=${tab}`)
      .then((items) => {
        if (!cancelled) setReviews(items);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setNotice({
            tone: "error",
            text: error instanceof ApiError ? error.message : "Could not load reviews.",
          });
          setReviews([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [tab]);

  const moderate = async (review: ModerationReview, isApproved: boolean) => {
    setBusyId(review.id);
    setNotice(null);
    try {
      await authorizedRequest(`/admin/reviews/${review.id}`, {
        method: "PATCH",
        body: { isApproved },
      });
      setReviews((current) => (current ?? []).filter((item) => item.id !== review.id));
      setNotice({ tone: "success", text: isApproved ? "Review published." : "Review hidden." });
    } catch (error: unknown) {
      setNotice({
        tone: "error",
        text: error instanceof ApiError ? error.message : "Could not update the review.",
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="font-serif text-3xl text-brown">Reviews</h1>
        <p className="mt-1 text-sm text-muted">
          Customer reviews appear on the store only after approval.
        </p>
      </header>

      <div className="flex gap-2">
        {(["pending", "approved"] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => {
              setTab(value);
            }}
            className={`px-4 py-2 text-sm capitalize ${tab === value ? "bg-brown text-cream" : "border border-line text-brown"}`}
          >
            {value}
          </button>
        ))}
      </div>

      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}

      {reviews === null ? (
        <p className="text-sm text-muted">Loading reviews…</p>
      ) : reviews.length === 0 ? (
        <p className="text-sm text-muted">No {tab} reviews.</p>
      ) : (
        <ul className="grid gap-4">
          {reviews.map((review) => (
            <li key={review.id} className="border border-line bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-brown">
                  <span className="font-medium">{review.productName}</span> · {review.rating}★ ·{" "}
                  {review.authorName}
                </p>
                <time className="text-xs text-muted" dateTime={review.createdAt}>
                  {formatDate(review.createdAt)}
                </time>
              </div>
              {review.title ? (
                <p className="mt-2 font-serif text-lg text-brown">{review.title}</p>
              ) : null}
              {review.body ? (
                <p className="mt-1 text-sm whitespace-pre-line text-brown-soft">{review.body}</p>
              ) : null}
              <div className="mt-4 flex gap-2">
                {review.isApproved ? (
                  <button
                    type="button"
                    disabled={busyId === review.id}
                    onClick={() => {
                      void moderate(review, false);
                    }}
                    className="border border-brown/30 px-4 py-2 text-xs tracking-wide text-brown uppercase disabled:opacity-50"
                  >
                    Hide
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busyId === review.id}
                    onClick={() => {
                      void moderate(review, true);
                    }}
                    className="bg-brown px-4 py-2 text-xs tracking-wide text-cream uppercase disabled:opacity-50"
                  >
                    Approve
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

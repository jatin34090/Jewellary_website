import type { ProductReviews } from "@/lib/api/types";
import { ReviewForm } from "./review-form";

/** Stars drawn from a 0–5 rating. Shown as text too, for screen readers. */
export function Stars({ value, size = "text-base" }: { value: number; size?: string }) {
  const filled = Math.round(value);
  return (
    <span
      className={`inline-flex gap-0.5 text-gold ${size}`}
      aria-label={`${value} out of 5 stars`}
    >
      {[1, 2, 3, 4, 5].map((star) => (
        <span key={star} aria-hidden="true" className={star <= filled ? "" : "text-line"}>
          ★
        </span>
      ))}
    </span>
  );
}

export function ProductReviewsSection({
  reviews,
  productSlug,
  productName,
}: {
  reviews: ProductReviews;
  productSlug: string;
  productName: string;
}) {
  const { rating, items } = reviews;

  return (
    <section aria-labelledby="reviews-heading" className="mt-24 border-t border-line pt-14">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="text-xs tracking-[0.25em] text-gold-deep uppercase">Reviews</p>
          <h2 id="reviews-heading" className="mt-2 font-serif text-3xl text-brown">
            What wearers say
          </h2>
          {rating.count > 0 && rating.average !== null ? (
            <p className="mt-3 flex items-center gap-3 text-sm text-brown-soft">
              <Stars value={rating.average} />
              <span>
                {rating.average.toFixed(1)} out of 5 · {rating.count} review
                {rating.count === 1 ? "" : "s"}
              </span>
            </p>
          ) : (
            <p className="mt-3 text-sm text-muted">
              No reviews yet. Be the first to share your thoughts.
            </p>
          )}
        </div>
        <ReviewForm productSlug={productSlug} productName={productName} />
      </div>

      {items.length > 0 ? (
        <ul className="mt-10 grid gap-6 md:grid-cols-2">
          {items.map((review) => (
            <li key={review.id} className="border border-line bg-white p-6">
              <div className="flex items-center justify-between gap-3">
                <Stars value={review.rating} size="text-sm" />
                <time dateTime={review.createdAt} className="text-xs text-muted">
                  {new Date(review.createdAt).toLocaleDateString("en-IN", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}
                </time>
              </div>
              {review.title ? (
                <h3 className="mt-3 font-serif text-lg text-brown">{review.title}</h3>
              ) : null}
              {review.body ? (
                <p className="mt-2 text-sm leading-relaxed whitespace-pre-line text-brown-soft">
                  {review.body}
                </p>
              ) : null}
              <p className="mt-4 text-xs tracking-wide text-muted">{review.authorName}</p>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

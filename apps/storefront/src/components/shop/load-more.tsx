"use client";

import { useEffect, useRef, useState } from "react";

import { browserGet } from "@/lib/api/browser-client";
import type { CursorPage, ProductSummary } from "@/lib/api/types";
import { toQueryString } from "@/lib/catalogue/query-string";
import { ProductCard } from "@/components/product/product-card";

interface LoadMoreProps {
  /** The active filters, as sent to the API. The cursor is added on each request. */
  query: Record<string, string | number | boolean | undefined>;
  initialItems: ProductSummary[];
  initialCursor: string | null;
}

/**
 * Infinite scroll over the product grid. The next page loads when the marker below the grid comes
 * into view. The button stays as a fallback, and it is the way to retry after an error (scrolling
 * does not retry automatically, so a failing request cannot loop).
 */
export function LoadMore({ query, initialItems, initialCursor }: LoadMoreProps) {
  const [items, setItems] = useState(initialItems);
  const [cursor, setCursor] = useState(initialCursor);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const markerRef = useRef<HTMLDivElement>(null);

  const loadNext = async () => {
    if (!cursor || loading) return;
    setLoading(true);
    setError(null);
    try {
      const page = await browserGet<CursorPage<ProductSummary>>(
        `/products${toQueryString({ ...query, cursor })}`,
      );
      setItems((current) => [...current, ...page.items]);
      setCursor(page.nextCursor);
    } catch {
      setError("We could not load more pieces. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  // Re-subscribes after each page, so a marker that is still on screen loads the following page too.
  useEffect(() => {
    const marker = markerRef.current;
    if (!marker || !cursor || error || loading) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void loadNext();
        }
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(marker);
    return () => {
      observer.disconnect();
    };
  }, [cursor, error, loading]);

  return (
    <div className="mt-12">
      <ul className="grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-3 lg:grid-cols-4 lg:gap-x-6">
        {items.map((product) => (
          <li key={product.id}>
            <ProductCard product={product} />
          </li>
        ))}
      </ul>

      {error ? (
        <p role="alert" className="mt-6 text-center text-sm text-gold-deep">
          {error}
        </p>
      ) : null}

      {cursor ? (
        <div className="mt-10 flex flex-col items-center gap-3">
          <div ref={markerRef} aria-hidden="true" className="h-px w-full" />
          <p role="status" aria-live="polite" className="text-xs tracking-wide text-muted">
            {loading ? "Loading more pieces…" : ""}
          </p>
          <button
            type="button"
            onClick={() => void loadNext()}
            disabled={loading}
            className="rounded border border-brown/30 px-8 py-3 text-sm tracking-[0.15em] text-brown uppercase transition-colors hover:border-brown disabled:opacity-50"
          >
            {loading ? "Loading…" : error ? "Try again" : "Load more"}
          </button>
        </div>
      ) : null}
    </div>
  );
}

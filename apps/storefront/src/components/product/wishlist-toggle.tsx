"use client";

import { toggleWishlist, wishlistStore } from "@/lib/wishlist/wishlist";
import { useLocalStore } from "@/lib/storage/use-local-store";

interface WishlistToggleProps {
  slug: string;
  name: string;
  className?: string;
  /** "icon" is a round heart for product cards. */
  variant?: "full" | "icon";
}

export function WishlistToggle({
  slug,
  name,
  className = "",
  variant = "full",
}: WishlistToggleProps) {
  const saved = useLocalStore(wishlistStore).includes(slug);
  const label = saved ? `Remove ${name} from wishlist` : `Save ${name} to wishlist`;

  if (variant === "icon") {
    return (
      <button
        type="button"
        aria-pressed={saved}
        aria-label={label}
        title={label}
        onClick={() => {
          wishlistStore.update((slugs) => toggleWishlist(slugs, slug));
        }}
        className={`flex h-9 w-9 items-center justify-center rounded-full bg-cream/95 text-brown shadow-sm transition-colors hover:text-gold-deep ${className}`}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill={saved ? "currentColor" : "none"}
          stroke="currentColor"
          strokeWidth="1.6"
          aria-hidden="true"
        >
          <path
            d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"
            strokeLinejoin="round"
          />
        </svg>
      </button>
    );
  }

  return (
    <button
      type="button"
      aria-pressed={saved}
      aria-label={label}
      onClick={() => {
        wishlistStore.update((slugs) => toggleWishlist(slugs, slug));
      }}
      className={`inline-flex items-center justify-center gap-2 rounded border px-4 py-3 text-sm transition-colors ${
        saved
          ? "border-gold bg-gold/15 text-brown"
          : "border-brown/25 text-brown hover:border-brown"
      } ${className}`}
    >
      <span aria-hidden="true">{saved ? "♥" : "♡"}</span>
      {saved ? "Saved to wishlist" : "Add to wishlist"}
    </button>
  );
}

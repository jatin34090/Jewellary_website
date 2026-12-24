"use client";

import { useState } from "react";

import { addLine, bagItemFor, bagStore, type ColourChoice } from "@/lib/bag/bag";
import type { Availability } from "@/lib/api/types";

interface AddToBagButtonProps {
  product: { id: string; slug: string; name: string; image: string | null };
  /** The colour to add. Null when the product has no colour to sell, which disables the button. */
  colour: ColourChoice | null;
  availability: Availability;
  className?: string;
  /** "icon" is a round quick-add button for product cards. */
  variant?: "full" | "icon";
}

export function AddToBagButton({
  product,
  colour,
  availability,
  className = "",
  variant = "full",
}: AddToBagButtonProps) {
  const [justAdded, setJustAdded] = useState(false);
  const unavailable = availability === "OUT_OF_STOCK" || colour === null;

  const handleClick = () => {
    if (!colour) return;
    bagStore.update((lines) => addLine(lines, bagItemFor(product, colour)));
    setJustAdded(true);
    window.setTimeout(() => {
      setJustAdded(false);
    }, 2000);
  };

  if (variant === "icon") {
    const label = unavailable
      ? `${product.name} is currently unavailable`
      : justAdded
        ? `${product.name} added to your bag`
        : `Add ${product.name} to bag`;
    return (
      <button
        type="button"
        onClick={handleClick}
        disabled={unavailable}
        aria-label={label}
        title={label}
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brown text-cream shadow-sm transition-colors hover:bg-brown-soft disabled:cursor-not-allowed disabled:bg-sand disabled:text-muted ${className}`}
      >
        {justAdded ? (
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : (
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            aria-hidden="true"
          >
            <path d="M12 5v14M5 12h14" strokeLinecap="round" />
          </svg>
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={unavailable}
      aria-live="polite"
      className={`inline-flex items-center justify-center rounded bg-brown px-6 py-3.5 text-sm font-medium tracking-[0.12em] text-cream uppercase transition-colors hover:bg-brown-soft disabled:cursor-not-allowed disabled:bg-sand disabled:text-muted ${className}`}
    >
      {unavailable ? "Currently unavailable" : justAdded ? "Added to your bag" : "Add to bag"}
    </button>
  );
}

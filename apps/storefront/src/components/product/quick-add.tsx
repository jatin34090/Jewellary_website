"use client";

import { useState } from "react";

import { AddToBagButton } from "./add-to-bag-button";
import { ChooseOptionsSheet } from "./choose-options-sheet";
import { initialVariant } from "./colour-swatches";
import type { ProductSummary } from "@/lib/api/types";

/**
 * The round "+" on a product card. A single-colour product is added straight to the bag. A product with
 * several colours opens the Choose Options sheet, so the shopper picks the colour first.
 */
export function QuickAdd({ product }: { product: ProductSummary }) {
  const [open, setOpen] = useState(false);
  const image = product.primaryImage?.url ?? null;
  const base = { id: product.id, slug: product.slug, name: product.name, image };

  if (product.variants.length > 1) {
    return (
      <>
        <button
          type="button"
          onClick={() => {
            setOpen(true);
          }}
          aria-label={`Choose options for ${product.name}`}
          title={`Choose options for ${product.name}`}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brown text-cream shadow-sm transition-colors hover:bg-brown-soft"
        >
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
        </button>
        {open ? (
          <ChooseOptionsSheet
            product={product}
            onClose={() => {
              setOpen(false);
            }}
          />
        ) : null}
      </>
    );
  }

  const only = initialVariant(product.variants);
  return (
    <AddToBagButton
      product={base}
      colour={only ? { id: only.id, name: only.name, isDefault: only.isDefault } : null}
      availability={product.availability}
      variant="icon"
    />
  );
}

import Image from "next/image";

import type { ProductVariant } from "@/lib/api/types";
import { cloudinarySized } from "@/lib/uploads/cloudinary-url";

/**
 * Colour swatches for choosing a variant. Each swatch is a radio in a group, so screen readers hear the colour
 * name and whether it is sold out. Sold-out colours stay selectable so the shopper can see the price.
 */
export function ColourSwatches({
  variants,
  selectedId,
  onSelect,
  size = "md",
}: {
  variants: ProductVariant[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  size?: "sm" | "md";
}) {
  const dimension = size === "sm" ? "size-8" : "size-10";
  return (
    <div role="radiogroup" aria-label="Colour" className="flex flex-wrap gap-3">
      {variants.map((variant) => {
        const checked = variant.id === selectedId;
        const soldOut = variant.availability === "OUT_OF_STOCK";
        return (
          <button
            key={variant.id}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={soldOut ? `${variant.name}, out of stock` : variant.name}
            title={variant.name}
            onClick={() => {
              onSelect(variant.id);
            }}
            className={`relative shrink-0 rounded-full p-1 transition-shadow ${dimension} ${
              checked ? "ring-2 ring-brown ring-offset-2 ring-offset-cream" : "ring-1 ring-line"
            }`}
          >
            <span
              className={`relative block h-full w-full overflow-hidden rounded-full bg-sand ${soldOut ? "opacity-40" : ""}`}
              style={
                variant.swatchImageUrl
                  ? undefined
                  : { backgroundColor: variant.swatchHex ?? "#d6cfc4" }
              }
            >
              {variant.swatchImageUrl ? (
                <Image
                  src={cloudinarySized(variant.swatchImageUrl, 40)}
                  alt=""
                  fill
                  unoptimized
                  sizes="40px"
                  className="object-cover"
                />
              ) : null}
            </span>
            {soldOut ? (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-1/2 h-px w-[130%] -translate-x-1/2 -translate-y-1/2 rotate-[-35deg] bg-brown/70"
              />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** The colour a shopper starts on: the default if it can be bought, else the first colour that can. */
export function initialVariant<T extends ProductVariant>(variants: T[]): T | null {
  return (
    variants.find((variant) => variant.isDefault && variant.availability !== "OUT_OF_STOCK") ??
    variants.find((variant) => variant.availability !== "OUT_OF_STOCK") ??
    variants.find((variant) => variant.isDefault) ??
    variants[0] ??
    null
  );
}

"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";

import { AvailabilityBadge } from "./availability-badge";
import { ColourSwatches, initialVariant } from "./colour-swatches";
import { addLine, bagItemFor, bagStore, type ColourChoice } from "@/lib/bag/bag";
import type { ProductSummary, ProductVariant } from "@/lib/api/types";
import { formatPrice } from "@/lib/money";

/**
 * "Choose Options" sheet for a product with several colours. It shows each colour's price and stock, and
 * adds the chosen colour to the bag, or buys it straight away.
 */
export function ChooseOptionsSheet({
  product,
  onClose,
}: {
  product: ProductSummary;
  onClose: () => void;
}) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [selectedId, setSelectedId] = useState<string | null>(
    () => initialVariant(product.variants)?.id ?? null,
  );
  const selected: ProductVariant | null =
    product.variants.find((variant) => variant.id === selectedId) ?? null;
  const soldOut = !selected || selected.availability === "OUT_OF_STOCK";
  const image = product.primaryImage;

  useEffect(() => {
    dialogRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  if (typeof document === "undefined") return null;

  const colourOf = (variant: ProductVariant): ColourChoice => ({
    id: variant.id,
    name: variant.name,
    isDefault: variant.isDefault,
  });

  const addSelected = (): void => {
    if (!selected || soldOut) return;
    bagStore.update((lines) =>
      addLine(
        lines,
        bagItemFor(
          { id: product.id, slug: product.slug, name: product.name, image: image?.url ?? null },
          colourOf(selected),
        ),
      ),
    );
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-brown/40 sm:items-center sm:p-6"
      onMouseDown={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="choose-options-title"
        tabIndex={-1}
        onMouseDown={(event) => {
          event.stopPropagation();
        }}
        className="max-h-[90vh] w-full overflow-y-auto bg-cream p-6 shadow-xl outline-none sm:max-w-md sm:rounded-md"
      >
        <div className="flex items-start justify-between gap-4">
          <h2 id="choose-options-title" className="font-serif text-2xl text-brown">
            Choose options
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mt-1 -mr-2 flex size-9 items-center justify-center text-xl text-brown hover:bg-cream-deep"
          >
            ×
          </button>
        </div>

        <div className="mt-5 flex gap-4">
          <div className="relative size-20 shrink-0 overflow-hidden rounded bg-sand">
            {image ? (
              <Image
                src={image.url}
                alt={image.altText ?? product.name}
                fill
                sizes="80px"
                className="object-cover"
              />
            ) : null}
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-serif text-lg leading-snug text-brown">{product.name}</p>
            {selected ? (
              <p className="mt-1 text-sm font-semibold text-brown">
                {formatPrice(selected.price)}
                {selected.compareAtPrice ? (
                  <span className="ml-2 text-xs font-normal text-muted line-through">
                    {formatPrice(selected.compareAtPrice)}
                  </span>
                ) : null}
              </p>
            ) : null}
          </div>
        </div>

        <div className="mt-6">
          <p className="text-sm text-brown">
            Colour: <span className="font-medium">{selected?.name ?? "Choose a colour"}</span>
          </p>
          <div className="mt-3">
            <ColourSwatches
              variants={product.variants}
              selectedId={selectedId}
              onSelect={setSelectedId}
              size="sm"
            />
          </div>
        </div>

        <div className="mt-5">
          {selected ? <AvailabilityBadge availability={selected.availability} /> : null}
        </div>

        <div className="mt-7 flex flex-col gap-3">
          <button
            type="button"
            disabled={soldOut}
            onClick={() => {
              addSelected();
              onClose();
            }}
            className="inline-flex items-center justify-center rounded bg-brown px-6 py-3.5 text-sm font-medium tracking-[0.12em] text-cream uppercase transition-colors hover:bg-brown-soft disabled:cursor-not-allowed disabled:bg-sand disabled:text-muted"
          >
            {soldOut ? "Currently unavailable" : "Add to bag"}
          </button>
          <button
            type="button"
            disabled={soldOut}
            onClick={() => {
              addSelected();
              onClose();
              router.push("/checkout");
            }}
            className="inline-flex items-center justify-center rounded border border-brown px-6 py-3.5 text-sm font-medium tracking-[0.12em] text-brown uppercase transition-colors hover:bg-cream-deep disabled:cursor-not-allowed disabled:border-line disabled:text-muted"
          >
            Buy now
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

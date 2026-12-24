"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect } from "react";

import { AvailabilityBadge } from "@/components/product/availability-badge";
import {
  adoptDefaultVariants,
  bagStore,
  countItems,
  lineKey,
  removeLine,
  setLineQuantity,
  MAX_LINE_QUANTITY,
  type BagLine,
} from "@/lib/bag/bag";
import type { ProductVariant } from "@/lib/api/types";
import { formatPaise, formatPrice, toPaise } from "@/lib/money";
import { useLocalStore } from "@/lib/storage/use-local-store";
import { useProductsBySlugs, type ProductLookup } from "@/lib/catalogue/use-products-by-slug";

export function BagView() {
  const lines = useLocalStore(bagStore);
  const slugs = lines.map((line) => line.slug);
  const { loading, products } = useProductsBySlugs(slugs);

  // Lines saved before colours existed are moved onto their product's default colour once it is known.
  useEffect(() => {
    if (!lines.some((line) => line.variantId === null)) return;
    const defaults = new Map<string, { id: string; name: string | null }>();
    for (const lookup of Object.values(products)) {
      if (typeof lookup === "string") continue;
      const fallback = lookup.variants.find((variant) => variant.isDefault);
      if (fallback) defaults.set(lookup.id, { id: fallback.id, name: null });
    }
    if (defaults.size > 0) {
      bagStore.update((current) => adoptDefaultVariants(current, defaults));
    }
  }, [lines, products]);

  if (lines.length === 0) {
    return (
      <div className="py-20 text-center">
        <p className="font-serif text-2xl text-brown">Your bag is empty.</p>
        <p className="mt-3 text-sm text-muted">
          Find a piece you love and it will wait for you here.
        </p>
        <Link
          href="/shop"
          className="mt-8 inline-flex rounded bg-brown px-8 py-3.5 text-sm tracking-[0.15em] text-cream uppercase hover:bg-brown-soft"
        >
          Continue shopping
        </Link>
      </div>
    );
  }

  // Subtotal uses fresh prices of each colour, and only items that can currently be bought.
  let subtotalPaise = 0;
  let purchasable = 0;
  for (const line of lines) {
    const variant = colourFor(line, products[line.slug]);
    if (variant && variant.availability !== "OUT_OF_STOCK") {
      subtotalPaise += toPaise(variant.price) * line.quantity;
      purchasable += line.quantity;
    }
  }

  return (
    <div className="grid gap-10 lg:grid-cols-[1fr_360px]">
      <section aria-label="Items in your bag">
        <p className="mb-4 text-sm text-muted">
          {countItems(lines)} {countItems(lines) === 1 ? "piece" : "pieces"}
        </p>
        <ul className="divide-y divide-line border-y border-line">
          {lines.map((line) => (
            <BagRow
              key={lineKey(line)}
              line={line}
              lookup={products[line.slug]}
              loading={loading}
            />
          ))}
        </ul>
      </section>

      <aside className="h-fit rounded-md border border-line bg-cream-deep/60 p-6 lg:sticky lg:top-40">
        <h2 className="font-serif text-2xl text-brown">Summary</h2>
        <dl className="mt-6 space-y-3 text-sm">
          <div className="flex justify-between">
            <dt className="text-muted">Subtotal ({purchasable} available)</dt>
            <dd className="text-brown">{loading ? "…" : formatPaise(subtotalPaise)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted">Delivery</dt>
            <dd className="text-muted">Calculated at checkout</dd>
          </div>
        </dl>
        <div className="mt-6 border-t border-line pt-4 text-xs text-muted">
          Prices and stock are checked again when you place your order.
        </div>
        <Link
          href="/checkout"
          className="mt-6 flex w-full items-center justify-center rounded bg-brown px-6 py-3.5 text-sm tracking-[0.15em] text-cream uppercase transition-colors hover:bg-brown-soft"
        >
          Proceed to checkout
        </Link>
        <Link
          href="/shop"
          className="mt-4 block text-center text-sm text-brown-soft underline-offset-4 hover:underline"
        >
          Continue shopping
        </Link>
      </aside>
    </div>
  );
}

/**
 * The colour a bag line refers to, from the fresh product data. A line with no colour yet uses the default.
 * Returns null when that colour is no longer sold.
 */
function colourFor(line: BagLine, lookup: ProductLookup | undefined): ProductVariant | null {
  if (!lookup || typeof lookup === "string") return null;
  const variants = lookup.variants;
  if (line.variantId) return variants.find((variant) => variant.id === line.variantId) ?? null;
  return variants.find((variant) => variant.isDefault) ?? null;
}

function BagRow({
  line,
  lookup,
  loading,
}: {
  line: BagLine;
  lookup: ProductLookup | undefined;
  loading: boolean;
}) {
  const variant = colourFor(line, lookup);
  const unavailable = lookup === "missing" || (lookup && typeof lookup !== "string" && !variant);
  const key = lineKey(line);

  return (
    <li className="flex gap-4 py-5 sm:gap-6">
      <Link
        href={`/products/${line.slug}`}
        className="relative size-24 shrink-0 overflow-hidden rounded bg-sand sm:size-28"
      >
        {line.image ? (
          <Image src={line.image} alt={line.name} fill sizes="112px" className="object-cover" />
        ) : null}
      </Link>

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex justify-between gap-4">
          <div className="min-w-0">
            <Link
              href={`/products/${line.slug}`}
              className="font-serif text-lg text-brown hover:text-gold-deep"
            >
              {line.name}
            </Link>
            {line.variantName ? (
              <p className="text-sm text-muted">Colour: {line.variantName}</p>
            ) : null}
          </div>
          <p className="shrink-0 text-sm text-brown">
            {variant && !loading ? formatPrice(variant.price) : ""}
          </p>
        </div>

        {unavailable ? (
          <p className="text-sm text-gold-deep">This piece is no longer available.</p>
        ) : lookup === "error" ? (
          <p className="text-sm text-gold-deep">
            We could not check this piece. Refresh to try again.
          </p>
        ) : variant ? (
          <AvailabilityBadge availability={variant.availability} />
        ) : null}

        <div className="mt-auto flex items-center justify-between gap-4">
          {unavailable ? null : (
            <div
              className="inline-flex items-center rounded border border-line bg-white"
              role="group"
              aria-label={`Quantity for ${line.name}${line.variantName ? `, ${line.variantName}` : ""}`}
            >
              <button
                type="button"
                className="size-9 text-lg text-brown hover:bg-cream-deep"
                aria-label="Decrease quantity"
                onClick={() => {
                  bagStore.update((lines) => setLineQuantity(lines, key, line.quantity - 1));
                }}
                disabled={line.quantity <= 1}
              >
                −
              </button>
              <span className="w-8 text-center text-sm tabular-nums" aria-live="polite">
                {line.quantity}
              </span>
              <button
                type="button"
                className="size-9 text-lg text-brown hover:bg-cream-deep disabled:opacity-40"
                aria-label="Increase quantity"
                onClick={() => {
                  bagStore.update((lines) => setLineQuantity(lines, key, line.quantity + 1));
                }}
                disabled={line.quantity >= MAX_LINE_QUANTITY}
              >
                +
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              bagStore.update((lines) => removeLine(lines, key));
            }}
            className="text-xs text-muted underline-offset-4 hover:text-brown hover:underline"
          >
            Remove
          </button>
        </div>
      </div>
    </li>
  );
}

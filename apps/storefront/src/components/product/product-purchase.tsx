"use client";

import { useRouter } from "next/navigation";

import { AddToBagButton } from "./add-to-bag-button";
import { AvailabilityBadge } from "./availability-badge";
import { ColourSwatches, initialVariant } from "./colour-swatches";
import { WishlistToggle } from "./wishlist-toggle";
import { addLine, bagItemFor, bagStore } from "@/lib/bag/bag";
import type { ProductDetail } from "@/lib/api/types";
import { formatPrice, toPaise } from "@/lib/money";

/**
 * Price, rating, colour choice, stock and the buy buttons on the product page. Choosing a colour changes the
 * price and the stock status shown, and the bag line that Add to bag creates. On small screens the buy buttons
 * stay pinned to the bottom of the viewport.
 */
export function ProductPurchase({
  product,
  selectedId,
  onSelect,
}: {
  product: ProductDetail;
  /** The colour shown on the page. The page owns it, so the photos follow the same choice. */
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const router = useRouter();
  const colours = product.variants;
  const selected = colours.find((variant) => variant.id === selectedId) ?? initialVariant(colours);

  const price = selected?.price ?? product.price;
  const compareAt = selected?.compareAtPrice ?? product.compareAtPrice;
  const discount = discountPercent(price, compareAt);
  const availability = selected?.availability ?? product.availability;
  const unavailable = availability === "OUT_OF_STOCK" || !selected;

  const productForBag = {
    id: product.id,
    slug: product.slug,
    name: product.name,
    image: selected?.media.images[0]?.url ?? product.images[0]?.url ?? null,
  };
  const colourChoice = selected
    ? { id: selected.id, name: selected.name, isDefault: selected.isDefault }
    : null;

  const buyNow = () => {
    if (!colourChoice) return;
    bagStore.update((lines) => addLine(lines, bagItemFor(productForBag, colourChoice)));
    router.push("/checkout");
  };

  return (
    <>
      <div className="mt-6 flex items-start justify-between gap-4">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          {compareAt ? (
            <span className="text-base text-muted line-through">{formatPrice(compareAt)}</span>
          ) : null}
          <span className="font-serif text-2xl text-brown sm:text-3xl">{formatPrice(price)}</span>
          {discount ? (
            <span className="rounded bg-brown px-2 py-0.5 text-[11px] font-semibold tracking-wide text-cream uppercase">
              {discount}% off
            </span>
          ) : null}
        </div>
        <WishlistToggle
          slug={product.slug}
          name={product.name}
          variant="icon"
          className="shrink-0"
        />
      </div>
      <p className="mt-1 text-xs text-muted">Inclusive of all taxes</p>

      {product.rating.count > 0 && product.rating.average !== null ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-brown">
          <span aria-hidden="true" className="text-gold-deep">
            {"★".repeat(Math.round(product.rating.average))}
          </span>
          <span>{product.rating.average.toFixed(1)}</span>
          <span className="text-muted">| {product.rating.count} reviews</span>
        </p>
      ) : null}

      <div className="mt-4">
        <AvailabilityBadge availability={availability} />
      </div>

      {colours.length > 1 && selected ? (
        <div className="mt-7">
          <p className="text-sm text-brown">
            Colour: <span className="font-medium">{selected.name}</span>
          </p>
          <div className="mt-3">
            <ColourSwatches variants={colours} selectedId={selected.id} onSelect={onSelect} />
          </div>
        </div>
      ) : null}

      {/* Inline buttons on larger screens; the pinned bar below takes over on small ones. */}
      <div className="mt-8 hidden gap-3 lg:flex">
        <AddToBagButton
          product={productForBag}
          colour={colourChoice}
          availability={availability}
          className="flex-1"
        />
        <BuyNowButton onClick={buyNow} disabled={unavailable} className="min-w-0 flex-1" />
      </div>

      <div className="mt-6 hidden lg:block">
        <WishlistToggle slug={product.slug} name={product.name} className="w-full" />
      </div>

      <p className="mt-4 text-xs text-muted">
        Final price, delivery and payment are confirmed at checkout.
      </p>

      <div className="fixed inset-x-0 bottom-0 z-40 flex max-w-full gap-2 border-t border-line bg-cream/95 px-3 py-3 backdrop-blur sm:gap-3 sm:px-4 lg:hidden">
        <BuyNowButton onClick={buyNow} disabled={unavailable} className="flex-1" />
        <AddToBagButton
          product={productForBag}
          colour={colourChoice}
          availability={availability}
          className="min-w-0 flex-1"
        />
      </div>
    </>
  );
}

function BuyNowButton({
  onClick,
  disabled,
  className = "",
}: {
  onClick: () => void;
  disabled: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center justify-center rounded border border-brown px-3 py-3.5 text-sm font-medium tracking-[0.12em] sm:px-6 text-brown uppercase transition-colors hover:bg-brown hover:text-cream disabled:cursor-not-allowed disabled:border-line disabled:text-muted ${className}`}
    >
      Buy now
    </button>
  );
}

/** Whole-number percentage off, computed in paise so rounding is exact. Null when there is no discount. */
function discountPercent(price: string, compareAt: string | null): number | null {
  if (!compareAt) return null;
  const now = toPaise(price);
  const was = toPaise(compareAt);
  if (was <= now) return null;
  return Math.round(((was - now) / was) * 100);
}

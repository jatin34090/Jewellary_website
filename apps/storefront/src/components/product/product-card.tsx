import Image from "next/image";
import Link from "next/link";

import { formatPrice, toPaise } from "@/lib/money";
import { cloudinarySized } from "@/lib/uploads/cloudinary-url";
import { productTags, TAG_CLASS } from "@/lib/product/tags";
import type { ProductSummary } from "@/lib/api/types";
import { QuickAdd } from "./quick-add";
import { AvailabilityBadge } from "./availability-badge";
import { WishlistToggle } from "./wishlist-toggle";

/**
 * Product tile for grids: large image with wishlist, tags and rating over it; price row with a
 * quick add-to-bag button; then the name. Works on the server and in client components.
 */
export function ProductCard({
  product,
  priority = false,
}: {
  product: ProductSummary;
  priority?: boolean;
}) {
  const image = product.primaryImage;
  const tags = productTags(product);
  // Colours can be priced differently. The card shows the lowest price, marked "From" when they differ.
  const colourPrices = product.variants.map((variant) => variant.price);
  const lowestPrice = colourPrices.reduce(
    (lowest, price) => (toPaise(price) < toPaise(lowest) ? price : lowest),
    colourPrices[0] ?? product.price,
  );
  const priceVaries = new Set(colourPrices).size > 1;
  const { rating } = product;

  return (
    <article className="group relative flex flex-col">
      <div className="relative">
        <Link
          href={`/products/${product.slug}`}
          className="relative block aspect-[4/5] overflow-hidden bg-sand"
        >
          {image ? (
            <Image
              src={cloudinarySized(image.url, 360)}
              alt={image.altText ?? product.name}
              fill
              unoptimized
              sizes="(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw"
              preload={priority}
              className="object-contain p-3"
            />
          ) : (
            <span className="flex h-full items-center justify-center font-serif text-sm text-muted">
              {product.name}
            </span>
          )}
        </Link>

        {tags.length > 0 ? (
          <span className="pointer-events-none absolute left-3 top-3 flex flex-col items-start gap-1.5">
            {tags.map((tag) => (
              <span
                key={tag.label}
                className={`px-2.5 py-1 text-[10px] tracking-[0.15em] uppercase ${TAG_CLASS[tag.tone]}`}
              >
                {tag.label}
              </span>
            ))}
          </span>
        ) : null}

        <div className="absolute right-3 top-3">
          <WishlistToggle slug={product.slug} name={product.name} variant="icon" />
        </div>

        {rating.count > 0 && rating.average !== null ? (
          <span className="absolute right-3 bottom-3 flex items-center gap-1 bg-cream/95 px-2 py-1 text-xs text-brown shadow-sm">
            <span>{rating.average.toFixed(1)}</span>
            <span aria-hidden="true" className="text-gold">
              ★
            </span>
            <span className="text-muted">|</span>
            <span>{rating.count}</span>
            <span className="sr-only">reviews</span>
          </span>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col gap-2 pt-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-[15px] font-semibold tracking-wide text-brown">
              {priceVaries ? "From " : ""}
              {formatPrice(lowestPrice)}
            </span>
            {product.compareAtPrice ? (
              <span className="text-xs text-muted line-through">
                {formatPrice(product.compareAtPrice)}
              </span>
            ) : null}
            {product.discountPercent ? (
              <span className="text-xs text-gold-deep">{product.discountPercent}% off</span>
            ) : null}
          </div>
          <QuickAdd product={product} />
        </div>

        <h3 className="font-serif text-[15px] leading-snug text-brown">
          <Link href={`/products/${product.slug}`} className="hover:text-gold-deep">
            {product.name}
          </Link>
        </h3>
        {product.availability !== "IN_STOCK" ? (
          <AvailabilityBadge availability={product.availability} />
        ) : null}
      </div>
    </article>
  );
}

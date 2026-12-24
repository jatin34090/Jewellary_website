"use client";

import type { ReactNode } from "react";
import { useState } from "react";

import { ImageGallery } from "./image-gallery";
import { ProductPurchase } from "./product-purchase";
import { initialVariant } from "./colour-swatches";
import type { ProductDetail } from "@/lib/api/types";

/**
 * The product page body. The chosen colour decides which photos and video the gallery shows, so the
 * media changes with the colour. `header` and `footer` are server-rendered content around the buy panel.
 */
export function ProductDetailView({
  product,
  header,
  footer,
}: {
  product: ProductDetail;
  header: ReactNode;
  footer: ReactNode;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(
    () => initialVariant(product.variants)?.id ?? null,
  );
  const selected =
    product.variants.find((variant) => variant.id === selectedId) ??
    initialVariant(product.variants);
  const media = selected?.media ?? { images: product.images, video: product.video };

  return (
    <div className="grid gap-10 lg:grid-cols-2 lg:gap-16">
      <div className="grid gap-6">
        <ImageGallery key={selected?.id ?? "product"} images={media.images} name={product.name} />
        {media.video ? (
          <video
            key={media.video.url}
            controls
            preload="metadata"
            poster={media.video.posterUrl ?? undefined}
            src={media.video.url}
            aria-label={`Video of ${product.name}`}
            className="aspect-video w-full rounded-md bg-sand"
          />
        ) : null}
      </div>

      <div className="flex flex-col">
        {header}
        <ProductPurchase
          product={product}
          selectedId={selected?.id ?? null}
          onSelect={setSelectedId}
        />
        {footer}
      </div>
    </div>
  );
}

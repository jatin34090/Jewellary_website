import type { ProductSummary } from "@/lib/api/types";

/** A product badge. Tags are derived from catalogue data, so no separate tag setup is needed. */
export interface ProductTag {
  label: string;
  tone: "dark" | "gold";
}

export const NEW_ARRIVAL_DAYS = 30;
export const BEST_SELLER_MIN_SALES = 10;

type TaggableProduct = Pick<
  ProductSummary,
  "createdAt" | "salesCount" | "isFeatured" | "availability"
>;

/** Returns up to `limit` tags in priority order: new arrival, best seller, featured, low stock. */
export function productTags(product: TaggableProduct, limit = 2, now = Date.now()): ProductTag[] {
  const tags: ProductTag[] = [];
  const ageDays = (now - new Date(product.createdAt).getTime()) / 86_400_000;

  if (ageDays <= NEW_ARRIVAL_DAYS) tags.push({ label: "New arrival", tone: "gold" });
  if (product.salesCount >= BEST_SELLER_MIN_SALES)
    tags.push({ label: "Best seller", tone: "dark" });
  if (product.isFeatured) tags.push({ label: "Featured", tone: "dark" });
  if (product.availability === "LOW_STOCK") tags.push({ label: "Only a few left", tone: "gold" });

  return tags.slice(0, limit);
}

export const TAG_CLASS: Record<ProductTag["tone"], string> = {
  dark: "bg-brown text-cream",
  gold: "bg-gold text-brown",
};

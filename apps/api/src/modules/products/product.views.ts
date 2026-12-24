import type { Prisma } from "@jewellery/database";

import { stockStatus, type StockStatus } from "../inventory/stock-status";
import { videoPosterUrl } from "../uploads/cloudinary";

/**
 * Prisma include definitions and response mappers. Keeping them together means every product
 * query loads exactly the fields its response needs, and the public shapes stay in one place.
 */

const inventorySelect = {
  quantityOnHand: true,
  quantityReserved: true,
  lowStockThreshold: true,
} as const;

const variantSelect = {
  id: true,
  sku: true,
  name: true,
  swatchHex: true,
  swatchImageUrl: true,
  priceOverride: true,
  compareAtPrice: true,
  isDefault: true,
  isActive: true,
  sortOrder: true,
  useOwnMedia: true,
  createdAt: true,
  updatedAt: true,
} as const;

/** A variant's own photos and video. Only used when useOwnMedia is set. */
const variantMediaSelect = {
  images: {
    select: {
      id: true,
      url: true,
      publicId: true,
      altText: true,
      sortOrder: true,
      isPrimary: true,
    },
    orderBy: [{ isPrimary: "desc" as const }, { sortOrder: "asc" as const }],
  },
  videoUrl: true,
  videoPublicId: true,
};

/** Public variant: its own price and availability. Exact stock counts are never sent. */
export interface PublicVariant {
  id: string;
  sku: string;
  name: string;
  swatchHex: string | null;
  swatchImageUrl: string | null;
  price: string;
  compareAtPrice: string | null;
  isDefault: boolean;
  availability: StockStatus;
}

/** Card view: one image, and stock levels to derive availability. */
/** Only approved reviews count towards the public rating. */
const approvedRatings = {
  reviews: { where: { isApproved: true }, select: { rating: true } },
} as const;

/** Shoppers see only live, active variants. Stock is read per variant. */
export const summaryInclude = {
  images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1 },
  variants: {
    where: { deletedAt: null, isActive: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: { ...variantSelect, inventory: { select: inventorySelect } },
  },
  ...approvedRatings,
} satisfies Prisma.ProductInclude;

/** Detail view: all images and categories, plus variants with stock levels for availability. */
export const detailInclude = {
  images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }] },
  variants: {
    where: { deletedAt: null, isActive: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: {
      ...variantSelect,
      ...variantMediaSelect,
      inventory: { select: inventorySelect },
    },
  },
  ...approvedRatings,
  categories: {
    select: {
      category: { select: { id: true, name: true, slug: true, isActive: true, deletedAt: true } },
    },
  },
} satisfies Prisma.ProductInclude;

/** Admin view: full stock numbers and every category assignment. Inactive variants are included. */
export const adminInclude = {
  images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }] },
  variants: {
    where: { deletedAt: null },
    orderBy: [{ isDefault: "desc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
    include: {
      inventory: true,
      images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }] },
    },
  },
  categories: {
    select: { category: { select: { id: true, name: true, slug: true } } },
  },
} satisfies Prisma.ProductInclude;

export type SummaryRow = Prisma.ProductGetPayload<{ include: typeof summaryInclude }>;
export type DetailRow = Prisma.ProductGetPayload<{ include: typeof detailInclude }>;
export type AdminRow = Prisma.ProductGetPayload<{ include: typeof adminInclude }>;

export interface PublicProductSummary {
  id: string;
  slug: string;
  name: string;
  material: string | null;
  price: string;
  compareAtPrice: string | null;
  discountPercent: number | null;
  isFeatured: boolean;
  /** Average of approved reviews (one decimal place, null with no reviews) and the number of reviews. */
  rating: { average: number | null; count: number };
  /** ISO timestamp. Drives the "New arrival" tag on the storefront. */
  createdAt: string;
  /** Units sold. Drives the "Best seller" tag on the storefront. */
  salesCount: number;
  primaryImage: { url: string; altText: string | null } | null;
  /** Best state across the active variants. In stock when any variant is in stock. */
  availability: StockStatus;
  /** Active colour options in display order. Products without options have one "Default" variant. */
  variants: PublicVariant[];
}

/** The photos and video a shopper sees while this colour is selected. */
export interface VariantMedia {
  images: { url: string; altText: string | null }[];
  video: { url: string; posterUrl: string | null } | null;
}

export interface PublicVariantDetail extends PublicVariant {
  media: VariantMedia;
}

export interface PublicProductDetail extends PublicProductSummary {
  sku: string;
  description: string;
  weightGrams: string | null;
  video: { url: string; posterUrl: string | null } | null;
  images: { url: string; altText: string | null; isPrimary: boolean }[];
  /** Each colour with the media it shows. Colours that share the product's media point at the same photos. */
  variants: PublicVariantDetail[];
  categories: { id: string; name: string; slug: string }[];
  related: PublicProductSummary[];
}

export interface AdminProductView {
  id: string;
  sku: string;
  slug: string;
  name: string;
  description: string;
  status: string;
  price: string;
  compareAtPrice: string | null;
  weightGrams: string | null;
  material: string | null;
  isFeatured: boolean;
  salesCount: number;
  videoUrl: string | null;
  videoPublicId: string | null;
  categories: { id: string; name: string; slug: string }[];
  images: {
    id: string;
    url: string;
    publicId: string;
    altText: string | null;
    sortOrder: number;
    isPrimary: boolean;
  }[];
  /** Stock of the default variant, kept for clients written before variants. Use `variants` for real figures. */
  inventory: {
    quantityOnHand: number;
    quantityReserved: number;
    lowStockThreshold: number;
    availability: StockStatus;
  } | null;
  variants: AdminVariantView[];
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface AdminVariantView {
  id: string;
  sku: string;
  name: string;
  /** false: shoppers see the product's photos and video. true: this colour's own. */
  useOwnMedia: boolean;
  videoUrl: string | null;
  videoPublicId: string | null;
  images: {
    id: string;
    url: string;
    publicId: string;
    altText: string | null;
    sortOrder: number;
    isPrimary: boolean;
  }[];
  swatchHex: string | null;
  swatchImageUrl: string | null;
  /** Null when the product price applies. */
  priceOverride: string | null;
  /** The price the shopper pays for this variant. */
  price: string;
  compareAtPrice: string | null;
  isDefault: boolean;
  isActive: boolean;
  sortOrder: number;
  inventory: {
    quantityOnHand: number;
    quantityReserved: number;
    lowStockThreshold: number;
    availability: StockStatus;
  } | null;
  createdAt: Date;
  updatedAt: Date;
}

type Levels = {
  quantityOnHand: number;
  quantityReserved: number;
  lowStockThreshold: number;
} | null;

/** No inventory record means nothing can be sold, so the product reads as out of stock. */
export function availabilityOf(levels: Levels): StockStatus {
  return levels ? stockStatus(levels) : "OUT_OF_STOCK";
}

const AVAILABILITY_RANK: Record<StockStatus, number> = {
  IN_STOCK: 2,
  LOW_STOCK: 1,
  OUT_OF_STOCK: 0,
};

/** The most available state among the variants. A product with no live variant is out of stock. */
export function bestAvailability(variantLevels: Levels[]): StockStatus {
  return variantLevels.reduce<StockStatus>((best, levels) => {
    const current = availabilityOf(levels);
    return AVAILABILITY_RANK[current] > AVAILABILITY_RANK[best] ? current : best;
  }, "OUT_OF_STOCK");
}

type VariantRow = {
  id: string;
  sku: string;
  name: string;
  swatchHex: string | null;
  swatchImageUrl: string | null;
  priceOverride: Prisma.Decimal | null;
  compareAtPrice: Prisma.Decimal | null;
  isDefault: boolean;
  isActive: boolean;
  sortOrder: number;
  useOwnMedia: boolean;
  createdAt: Date;
  updatedAt: Date;
  inventory: NonNullable<Levels> | null;
};

type VariantMediaRow = {
  videoUrl: string | null;
  videoPublicId: string | null;
  images: {
    id: string;
    url: string;
    publicId: string;
    altText: string | null;
    sortOrder: number;
    isPrimary: boolean;
  }[];
};

/** A variant's price is its override when set, otherwise the product price. */
export function variantPrice(basePrice: Prisma.Decimal, priceOverride: Prisma.Decimal | null) {
  return priceOverride ?? basePrice;
}

export function toPublicVariant(basePrice: Prisma.Decimal, variant: VariantRow): PublicVariant {
  return {
    id: variant.id,
    sku: variant.sku,
    name: variant.name,
    swatchHex: variant.swatchHex,
    swatchImageUrl: variant.swatchImageUrl,
    price: variantPrice(basePrice, variant.priceOverride).toFixed(2),
    compareAtPrice: variant.compareAtPrice ? variant.compareAtPrice.toFixed(2) : null,
    isDefault: variant.isDefault,
    availability: availabilityOf(variant.inventory),
  };
}

export function toAdminVariant(
  basePrice: Prisma.Decimal,
  variant: VariantRow & VariantMediaRow,
): AdminVariantView {
  return {
    useOwnMedia: variant.useOwnMedia,
    videoUrl: variant.videoUrl,
    videoPublicId: variant.videoPublicId,
    images: variant.images,
    id: variant.id,
    sku: variant.sku,
    name: variant.name,
    swatchHex: variant.swatchHex,
    swatchImageUrl: variant.swatchImageUrl,
    priceOverride: variant.priceOverride ? variant.priceOverride.toFixed(2) : null,
    price: variantPrice(basePrice, variant.priceOverride).toFixed(2),
    compareAtPrice: variant.compareAtPrice ? variant.compareAtPrice.toFixed(2) : null,
    isDefault: variant.isDefault,
    isActive: variant.isActive,
    sortOrder: variant.sortOrder,
    inventory: variant.inventory
      ? {
          quantityOnHand: variant.inventory.quantityOnHand,
          quantityReserved: variant.inventory.quantityReserved,
          lowStockThreshold: variant.inventory.lowStockThreshold,
          availability: availabilityOf(variant.inventory),
        }
      : null,
    createdAt: variant.createdAt,
    updatedAt: variant.updatedAt,
  };
}

export function discountPercentOf(
  price: Prisma.Decimal,
  compareAtPrice: Prisma.Decimal | null,
): number | null {
  if (!compareAtPrice || compareAtPrice.lte(price)) return null;
  return compareAtPrice.minus(price).div(compareAtPrice).times(100).round().toNumber();
}

/** Average to one decimal place. Count is the number of approved reviews. */
export function summarizeRatings(reviews: { rating: number }[]): {
  average: number | null;
  count: number;
} {
  if (reviews.length === 0) return { average: null, count: 0 };
  const total = reviews.reduce((sum, review) => sum + review.rating, 0);
  return { average: Math.round((total / reviews.length) * 10) / 10, count: reviews.length };
}

export function toPublicSummary(row: SummaryRow): PublicProductSummary {
  const primary = row.images[0];
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    material: row.material,
    price: row.price.toFixed(2),
    compareAtPrice: row.compareAtPrice ? row.compareAtPrice.toFixed(2) : null,
    discountPercent: discountPercentOf(row.price, row.compareAtPrice),
    isFeatured: row.isFeatured,
    rating: summarizeRatings(row.reviews),
    createdAt: row.createdAt.toISOString(),
    salesCount: row.salesCount,
    primaryImage: primary ? { url: primary.url, altText: primary.altText } : null,
    availability: bestAvailability(row.variants.map((variant) => variant.inventory)),
    variants: row.variants.map((variant) => toPublicVariant(row.price, variant)),
  };
}

export function toPublicDetail(
  row: DetailRow,
  related: PublicProductSummary[],
): PublicProductDetail {
  return {
    ...toPublicSummary({ ...row, images: row.images.slice(0, 1) }),
    sku: row.sku,
    description: row.description,
    weightGrams: row.weightGrams ? row.weightGrams.toFixed(2) : null,
    video: row.videoUrl ? { url: row.videoUrl, posterUrl: videoPosterUrl(row.videoUrl) } : null,
    images: row.images.map((image) => ({
      url: image.url,
      altText: image.altText,
      isPrimary: image.isPrimary,
    })),
    variants: row.variants.map((variant) => ({
      ...toPublicVariant(row.price, variant),
      media: variantMedia(row, variant),
    })),
    categories: row.categories
      .map((link) => link.category)
      .filter((category) => category.isActive && category.deletedAt === null)
      .map((category) => ({ id: category.id, name: category.name, slug: category.slug })),
    related,
  };
}

/**
 * The media a colour shows. A colour that uses the product's media gets the product's photos and video.
 * A colour with its own media gets its own photos (falling back to the product's when it has none, so the
 * gallery is never empty) and its own video. Its video never falls back to the product's.
 */
export function variantMedia(
  product: { images: { url: string; altText: string | null }[]; videoUrl: string | null },
  variant: VariantMediaRow & { useOwnMedia: boolean },
): VariantMedia {
  const productMedia: VariantMedia = {
    images: product.images.map((image) => ({ url: image.url, altText: image.altText })),
    video: product.videoUrl
      ? { url: product.videoUrl, posterUrl: videoPosterUrl(product.videoUrl) }
      : null,
  };
  if (!variant.useOwnMedia) return productMedia;
  return {
    images:
      variant.images.length > 0
        ? variant.images.map((image) => ({ url: image.url, altText: image.altText }))
        : productMedia.images,
    video: variant.videoUrl
      ? { url: variant.videoUrl, posterUrl: videoPosterUrl(variant.videoUrl) }
      : null,
  };
}

/** Stock of the default variant, for clients written before variants existed. */
function defaultInventory(row: AdminRow): AdminProductView["inventory"] {
  const variant = row.variants.find((candidate) => candidate.isDefault) ?? row.variants[0];
  const levels = variant?.inventory;
  return levels
    ? {
        quantityOnHand: levels.quantityOnHand,
        quantityReserved: levels.quantityReserved,
        lowStockThreshold: levels.lowStockThreshold,
        availability: availabilityOf(levels),
      }
    : null;
}

export function toAdminView(row: AdminRow): AdminProductView {
  return {
    id: row.id,
    sku: row.sku,
    slug: row.slug,
    name: row.name,
    description: row.description,
    status: row.status,
    price: row.price.toFixed(2),
    compareAtPrice: row.compareAtPrice ? row.compareAtPrice.toFixed(2) : null,
    weightGrams: row.weightGrams ? row.weightGrams.toFixed(2) : null,
    material: row.material,
    isFeatured: row.isFeatured,
    salesCount: row.salesCount,
    videoUrl: row.videoUrl,
    videoPublicId: row.videoPublicId,
    categories: row.categories.map((link) => link.category),
    images: row.images,
    inventory: defaultInventory(row),
    variants: row.variants.map((variant) => toAdminVariant(row.price, variant)),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    deletedAt: row.deletedAt,
  };
}

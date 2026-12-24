/** Shapes returned by the NestJS API. Keep in step with apps/api (see the catalogue module). */

export type Availability = "IN_STOCK" | "LOW_STOCK" | "OUT_OF_STOCK";

export interface ProductImage {
  url: string;
  altText: string | null;
  isPrimary: boolean;
}

/** One colour of a product. Products without colour options have one variant named "Default". */
export interface ProductVariant {
  id: string;
  sku: string;
  name: string;
  swatchHex: string | null;
  swatchImageUrl: string | null;
  /** Decimal string. The price this colour sells for (the product price unless it is overridden). */
  price: string;
  compareAtPrice: string | null;
  isDefault: boolean;
  availability: Availability;
}

export interface ProductSummary {
  id: string;
  slug: string;
  name: string;
  material: string | null;
  /** Decimal string, for example "12999.00". Parse with toPaise(), never with parseFloat(). */
  price: string;
  compareAtPrice: string | null;
  discountPercent: number | null;
  isFeatured: boolean;
  rating: { average: number | null; count: number };
  createdAt: string;
  salesCount: number;
  primaryImage: { url: string; altText: string | null } | null;
  /** Best availability across the active colours. */
  availability: Availability;
  /** Active colours in display order. */
  variants: ProductVariant[];
}

/** The photos and video a shopper sees while one colour is selected. */
export interface VariantMedia {
  images: { url: string; altText: string | null }[];
  video: { url: string; posterUrl: string | null } | null;
}

export interface ProductDetail extends ProductSummary {
  sku: string;
  description: string;
  weightGrams: string | null;
  video: { url: string; posterUrl: string | null } | null;
  images: ProductImage[];
  /** Each colour with the media it shows. */
  variants: (ProductVariant & { media: VariantMedia })[];
  categories: { id: string; name: string; slug: string }[];
  related: ProductSummary[];
}

export interface CategoryNode {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  imageUrl: string | null;
  children: CategoryNode[];
}

export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
  /** Matching products for the filters. The catalogue sends it on the first page only. */
  total?: number | null;
}

export type CatalogueSort = "newest" | "price_asc" | "price_desc" | "best_selling";

export interface PublicReview {
  id: string;
  rating: number;
  title: string | null;
  body: string | null;
  authorName: string;
  createdAt: string;
}

export interface ProductReviews {
  rating: { average: number | null; count: number };
  items: PublicReview[];
}

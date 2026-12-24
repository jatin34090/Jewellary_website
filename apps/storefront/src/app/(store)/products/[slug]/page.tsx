import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { productTags, TAG_CLASS } from "@/lib/product/tags";

import { ProductDetailView } from "@/components/product/product-detail-view";
import { ProductGrid } from "@/components/product/product-grid";
import { SITE } from "@/lib/config/site";
import { getProductDetail, getProductReviews } from "@/lib/catalogue/queries";
import { ProductReviewsSection } from "@/components/reviews/product-reviews";

// API-dependent: render per request so a deploy never bakes an empty catalogue into the static HTML.
export const dynamic = "force-dynamic";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const product = await getProductDetail(slug);
  if (!product) return { title: "Product not found" };

  return {
    title: product.name,
    description: product.description.slice(0, 160),
    openGraph: {
      title: product.name,
      description: product.description.slice(0, 160),
      images: product.images[0] ? [product.images[0].url] : [],
    },
  };
}

export default async function ProductPage({ params }: { params: Params }) {
  const { slug } = await params;
  const product = await getProductDetail(slug);
  if (!product) notFound();
  const reviews = await getProductReviews(product.slug);

  const primaryCategory = product.categories[0];
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: product.description,
    sku: product.sku,
    image: product.images.map((image) => image.url),
    brand: { "@type": "Brand", name: SITE.name },
    offers: {
      "@type": "Offer",
      priceCurrency: SITE.currency,
      price: product.price,
      availability:
        product.availability === "OUT_OF_STOCK"
          ? "https://schema.org/OutOfStock"
          : "https://schema.org/InStock",
    },
  };

  return (
    <div className="mx-auto max-w-7xl px-4 pt-10 pb-28 sm:px-6 sm:pt-14 lg:pb-14">
      <script
        type="application/ld+json"
        // JSON-LD must be inlined as text. Only our own catalogue data is serialised here.
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(structuredData).replace(/</g, "\\u003c"),
        }}
      />

      <nav aria-label="Breadcrumb" className="mb-8 text-xs text-muted">
        <ol className="flex flex-wrap items-center gap-2">
          <li>
            <Link href="/" className="hover:text-brown">
              Home
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li>
            <Link href="/shop" className="hover:text-brown">
              Shop
            </Link>
          </li>
          {primaryCategory ? (
            <>
              <li aria-hidden="true">/</li>
              <li>
                <Link href={`/shop?category=${primaryCategory.slug}`} className="hover:text-brown">
                  {primaryCategory.name}
                </Link>
              </li>
            </>
          ) : null}
          <li aria-hidden="true">/</li>
          <li className="text-brown" aria-current="page">
            {product.name}
          </li>
        </ol>
      </nav>

      <ProductDetailView
        product={product}
        header={
          <>
            {productTags(product, 4).length > 0 ? (
              <div className="mb-3 flex flex-wrap gap-2">
                {productTags(product, 4).map((tag) => (
                  <span
                    key={tag.label}
                    className={`px-3 py-1.5 text-[11px] tracking-[0.15em] uppercase ${TAG_CLASS[tag.tone]}`}
                  >
                    {tag.label}
                  </span>
                ))}
              </div>
            ) : null}
            {product.categories.length > 0 ? (
              <p className="text-xs tracking-[0.2em] text-gold-deep uppercase">
                {product.categories.map((category) => category.name).join(" · ")}
              </p>
            ) : null}

            <h1 className="mt-3 font-serif text-3xl leading-tight text-brown sm:text-4xl">
              {product.name}
            </h1>
            {product.material ? (
              <p className="mt-2 text-sm text-muted">{product.material}</p>
            ) : null}
          </>
        }
        footer={
          <>
            <dl className="mt-8 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-line pt-6 text-sm">
              <dt className="text-muted">SKU</dt>
              <dd className="text-brown">{product.sku}</dd>
              {product.weightGrams ? (
                <>
                  <dt className="text-muted">Approx. weight</dt>
                  <dd className="text-brown">{product.weightGrams} g</dd>
                </>
              ) : null}
            </dl>

            <div className="mt-8 border-t border-line pt-6">
              <h2 className="font-serif text-xl text-brown">About this piece</h2>
              <p className="mt-3 text-sm leading-relaxed whitespace-pre-line text-brown-soft">
                {product.description}
              </p>
            </div>
          </>
        }
      />

      <ProductReviewsSection
        reviews={reviews}
        productSlug={product.slug}
        productName={product.name}
      />

      {product.related.length > 0 ? (
        <section aria-labelledby="related-heading" className="mt-24">
          <h2 id="related-heading" className="mb-8 text-center font-serif text-3xl text-brown">
            You may also like
          </h2>
          <ProductGrid products={product.related} emptyMessage="" />
        </section>
      ) : null}
    </div>
  );
}

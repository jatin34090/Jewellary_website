import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

import { LoadMore } from "@/components/shop/load-more";
import {
  DEFAULT_SORT,
  ShopFilters,
  ShopSortBar,
  shopHref,
  type ShopFilterValues,
} from "@/components/shop/shop-filters";
import { ProductGrid } from "@/components/product/product-grid";
import { ApiError } from "@/lib/api/errors";
import type { CatalogueSort, CategoryNode } from "@/lib/api/types";
import {
  getCategoryTree,
  getProductPage,
  withFallback,
  type ProductQuery,
} from "@/lib/catalogue/queries";

// API-dependent: render per request so a deploy never bakes an empty catalogue into the static HTML.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Shop",
  description: "Browse every piece in the VRINOOR collection by category, price and style.",
};

const PAGE_SIZE = 24;
const SORTS: CatalogueSort[] = ["newest", "best_selling", "price_asc", "price_desc"];
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MONEY_PATTERN = /^\d{1,8}(\.\d{1,2})?$/;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Reads and sanitises the URL filters. Invalid values are dropped rather than sent to the API. */
function readFilters(params: Record<string, string | string[] | undefined>) {
  const text = (key: string): string => {
    const value = params[key];
    return typeof value === "string" ? value.trim() : "";
  };

  const sortValue = text("sort");
  const sort: CatalogueSort = (SORTS as string[]).includes(sortValue)
    ? (sortValue as CatalogueSort)
    : DEFAULT_SORT;
  const category = SLUG_PATTERN.test(text("category")) ? text("category") : "";
  const minPrice = MONEY_PATTERN.test(text("minPrice")) ? text("minPrice") : "";
  const maxPrice = MONEY_PATTERN.test(text("maxPrice")) ? text("maxPrice") : "";

  const values: ShopFilterValues = {
    q: text("q").slice(0, 100),
    category,
    minPrice,
    maxPrice,
    sort,
  };
  const featured = text("featured") === "true";

  return { values, featured };
}

export default async function ShopPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const { values, featured } = readFilters(params);

  const query: ProductQuery = {
    q: values.q || undefined,
    category: values.category || undefined,
    minPrice: values.minPrice || undefined,
    maxPrice: values.maxPrice || undefined,
    sort: values.sort,
    featured: featured || undefined,
    limit: PAGE_SIZE,
  };

  const [categories, page] = await Promise.all([
    withFallback<CategoryNode[]>(getCategoryTree, [], "categories"),
    getProductPage(query).then(
      (result) => ({ result, error: null as string | null }),
      (error: unknown) => ({
        result: { items: [], nextCursor: null, total: 0 },
        error:
          error instanceof ApiError && error.status === 400
            ? "Some filters are not valid. Check the price range and try again."
            : "We could not load the collection right now. Please try again shortly.",
      }),
    ),
  ]);

  const selected = values.category ? findCategory(categories, values.category) : undefined;
  const heading = featured
    ? "Featured pieces"
    : selected
      ? selected.name
      : values.q
        ? `Results for “${values.q}”`
        : "The collection";
  // The total for these filters comes from the API; it falls back to the loaded count if the API omits it.
  const count = page.result.items.length;
  const total = page.result.total ?? page.result.items.length;
  const countLabel = `${total} ${total === 1 ? "piece" : "pieces"}`;

  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
      {selected ? (
        <CategoryBanner category={selected} />
      ) : (
        <header className="mb-8">
          <p className="mb-2 text-xs tracking-[0.25em] text-gold-deep uppercase">Shop</p>
          <h1 className="font-serif text-4xl text-brown sm:text-5xl">{heading}</h1>
        </header>
      )}

      {selected && selected.children.length > 0 ? (
        <ul className="mb-8 flex gap-2 overflow-x-auto pb-1">
          {selected.children.map((child) => (
            <li key={child.id} className="shrink-0">
              <Link
                href={shopHref(values, { category: child.slug })}
                className="inline-block border border-brown/25 px-4 py-2 text-xs tracking-wide text-brown uppercase transition-colors hover:border-brown"
              >
                {child.name}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="grid gap-10 lg:grid-cols-[260px_1fr] lg:gap-14">
        <ShopFilters values={values} categories={categories} featured={featured} />
        <div className="min-w-0 pb-20 lg:pb-0">
          <ShopSortBar sort={values.sort} heading={countLabel} />

          {page.error ? (
            <p
              role="alert"
              className="mt-10 rounded-md border border-gold/40 bg-cream-deep px-5 py-4 text-sm text-brown"
            >
              {page.error}
            </p>
          ) : (
            <div className="mt-10">
              {count === 0 ? (
                <ProductGrid
                  products={[]}
                  emptyMessage="No pieces match these filters yet. Try clearing a filter."
                />
              ) : (
                // LoadMore renders the grid itself. Keyed on the filters, so a new search starts from its own first page.
                <LoadMore
                  key={JSON.stringify(query)}
                  query={{
                    q: query.q,
                    category: query.category,
                    minPrice: query.minPrice,
                    maxPrice: query.maxPrice,
                    sort: query.sort,
                    featured: query.featured,
                    limit: PAGE_SIZE,
                  }}
                  initialItems={page.result.items}
                  initialCursor={page.result.nextCursor}
                />
              )}
            </div>
          )}

          {selected?.description ? (
            <div className="mt-20 border-t border-line pt-10">
              <h2 className="font-serif text-2xl text-brown">About {selected.name}</h2>
              <p className="mt-4 max-w-3xl text-sm leading-relaxed text-brown-soft">
                {selected.description}
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** Category header: the category image as a banner, with its name and description. */
function CategoryBanner({ category }: { category: CategoryNode }) {
  return (
    <header className="relative mb-10 overflow-hidden bg-brown text-cream">
      {category.imageUrl ? (
        <Image
          src={category.imageUrl}
          alt=""
          fill
          sizes="100vw"
          className="object-cover opacity-70"
          aria-hidden="true"
        />
      ) : null}
      <div className="relative flex min-h-[180px] flex-col justify-end bg-gradient-to-t from-brown/80 to-transparent p-6 sm:p-10">
        <p className="mb-2 text-xs tracking-[0.25em] text-gold uppercase">Shop</p>
        <h1 className="font-serif text-4xl sm:text-5xl">{category.name}</h1>
        {category.description ? (
          <p className="mt-3 max-w-xl text-sm text-cream/90">{category.description}</p>
        ) : null}
      </div>
    </header>
  );
}

function findCategory(categories: CategoryNode[], slug: string): CategoryNode | undefined {
  for (const node of categories) {
    if (node.slug === slug) return node;
    const child = node.children.find((item) => item.slug === slug);
    if (child) return child;
  }
  return undefined;
}

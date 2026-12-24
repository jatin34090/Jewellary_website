import Link from "next/link";

import type { CatalogueSort, CategoryNode } from "@/lib/api/types";

import { ShopFilterForm } from "./shop-filter-form";
import { ShopFilterPanel } from "./shop-filter-panel";
import { SortSelect } from "./sort-select";

export interface ShopFilterValues {
  q: string;
  category: string;
  minPrice: string;
  maxPrice: string;
  sort: CatalogueSort;
}

export const DEFAULT_SORT: CatalogueSort = "best_selling";

export const SORT_OPTIONS: { value: CatalogueSort; label: string }[] = [
  { value: "best_selling", label: "Popular" },
  { value: "newest", label: "Newest" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
];

const PRICE_PRESETS = [
  { label: "Under ₹1,000", minPrice: "", maxPrice: "1000" },
  { label: "₹1,000 – ₹2,500", minPrice: "1000", maxPrice: "2500" },
  { label: "Above ₹2,500", minPrice: "2500", maxPrice: "" },
];

/** The form id lets the sort control outside the sidebar submit with these filters. */
export const FILTER_FORM_ID = "shop-filters";

/** Builds a /shop link that keeps the current filters and changes only the given ones. */
export function shopHref(
  values: ShopFilterValues,
  changes: Partial<ShopFilterValues> = {},
): string {
  const next = { ...values, ...changes };
  const params = new URLSearchParams();
  if (next.q) params.set("q", next.q);
  if (next.category) params.set("category", next.category);
  if (next.minPrice) params.set("minPrice", next.minPrice);
  if (next.maxPrice) params.set("maxPrice", next.maxPrice);
  if (next.sort !== DEFAULT_SORT) params.set("sort", next.sort);
  const query = params.toString();
  return query ? `/shop?${query}` : "/shop";
}

/**
 * Left sidebar on desktop; on phones it opens as a sheet from a sticky bottom bar.
 * A plain GET form: it works without JavaScript and the filters stay in the URL.
 */
export function ShopFilters({
  values,
  categories,
  featured,
}: {
  values: ShopFilterValues;
  categories: CategoryNode[];
  featured: boolean;
}) {
  const flattened = categories.flatMap((node) => [node, ...node.children]);
  const sortLinks = SORT_OPTIONS.map((option) => ({
    label: option.label,
    href: shopHref(values, { sort: option.value }),
    active: values.sort === option.value,
  }));

  return (
    <ShopFilterPanel activeCount={countActive(values)} sortLinks={sortLinks}>
      <ShopFilterForm id={FILTER_FORM_ID} action="/shop" className="flex flex-col gap-8">
        {featured ? <input type="hidden" name="featured" value="true" /> : null}

        <fieldset className="flex flex-col gap-3">
          <label htmlFor="q" className={groupLabel}>
            Search
          </label>
          <input
            id="q"
            name="q"
            type="search"
            defaultValue={values.q}
            placeholder="Ring, aurora, gold"
            maxLength={100}
            className={inputClass}
          />
        </fieldset>

        <fieldset className="flex flex-col gap-3">
          <legend className={groupLabel}>Category</legend>
          <label className={radioRow}>
            <input
              type="radio"
              name="category"
              value=""
              defaultChecked={!values.category}
              className={radioClass}
            />
            All jewellery
          </label>
          {flattened.map((node) => (
            <label key={node.id} className={radioRow}>
              <input
                type="radio"
                name="category"
                value={node.slug}
                defaultChecked={values.category === node.slug}
                className={radioClass}
              />
              {node.name}
            </label>
          ))}
        </fieldset>

        <fieldset className="flex flex-col gap-3">
          <legend className={groupLabel}>Price (₹)</legend>
          <div className="grid grid-cols-2 gap-3">
            <input
              id="minPrice"
              name="minPrice"
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              aria-label="Minimum price"
              placeholder="Min"
              defaultValue={values.minPrice}
              className={inputClass}
            />
            <input
              id="maxPrice"
              name="maxPrice"
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              aria-label="Maximum price"
              placeholder="Max"
              defaultValue={values.maxPrice}
              className={inputClass}
            />
          </div>
          <ul className="flex flex-wrap gap-2 pt-1">
            {PRICE_PRESETS.map((preset) => (
              <li key={preset.label}>
                <Link
                  href={shopHref(values, { minPrice: preset.minPrice, maxPrice: preset.maxPrice })}
                  className="inline-block border border-brown/25 px-3 py-1.5 text-xs text-brown transition-colors hover:border-brown"
                >
                  {preset.label}
                </Link>
              </li>
            ))}
          </ul>
        </fieldset>
      </ShopFilterForm>
    </ShopFilterPanel>
  );
}

/** Sort control above the grid (desktop). It is part of the filter form, so it submits with the filters. */
export function ShopSortBar({ sort, heading }: { sort: CatalogueSort; heading: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-4">
      <p className="font-serif text-lg text-brown">{heading}</p>
      <label className="hidden items-center gap-3 text-[13px] text-brown-soft lg:flex">
        <span className="tracking-wide uppercase">Sort by</span>
        <SortSelect formId={FILTER_FORM_ID} defaultValue={sort} options={SORT_OPTIONS} />
      </label>
    </div>
  );
}

function countActive(values: ShopFilterValues): number {
  return [values.q, values.category, values.minPrice, values.maxPrice].filter(Boolean).length;
}

const groupLabel = "text-[11px] tracking-[0.25em] text-gold-deep uppercase";
const inputClass =
  "w-full border border-line bg-white px-3 py-2.5 text-sm text-brown placeholder:text-muted focus:border-gold focus:outline-none";
const radioRow = "flex cursor-pointer items-center gap-3 text-sm text-brown-soft hover:text-brown";
const radioClass = "h-4 w-4 accent-brown";

"use client";

import type { CatalogueSort } from "@/lib/api/types";

import { submitFilterForm } from "./shop-filter-form";

/** Sort dropdown. It sits outside the filter form, so it submits that form by id when it changes. */
export function SortSelect({
  formId,
  defaultValue,
  options,
}: {
  formId: string;
  defaultValue: CatalogueSort;
  options: { value: CatalogueSort; label: string }[];
}) {
  return (
    <select
      name="sort"
      form={formId}
      defaultValue={defaultValue}
      onChange={(event) => {
        const form = event.currentTarget.form;
        if (form) submitFilterForm(form);
      }}
      className="border border-line bg-white px-3 py-2 text-sm text-brown focus:border-gold focus:outline-none"
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

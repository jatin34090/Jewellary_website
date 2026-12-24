"use client";

import { useRef, type ReactNode } from "react";

/** Leaves empty fields out of the address bar, then submits. Shared by the form and the sort select. */
export function submitFilterForm(form: HTMLFormElement) {
  form.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[name]").forEach((field) => {
    if (field.value === "") field.disabled = true;
  });
  form.requestSubmit();
}

/**
 * The filter form applies as soon as the customer changes something. Text and price inputs apply
 * when they lose focus (or on Enter), so typing does not reload the page on every keystroke.
 * Choosing the category that is already selected clears it, which removes that filter.
 */
export function ShopFilterForm({
  id,
  action,
  children,
  className,
}: {
  id: string;
  action: string;
  children: ReactNode;
  className?: string;
}) {
  const wasCheckedCategory = useRef<HTMLInputElement | null>(null);

  const submit = submitFilterForm;

  return (
    <form
      id={id}
      action={action}
      method="get"
      className={className}
      onMouseDown={(event) => {
        const target = event.target;
        wasCheckedCategory.current =
          target instanceof HTMLInputElement &&
          target.type === "radio" &&
          target.name === "category" &&
          target.checked &&
          target.value !== ""
            ? target
            : null;
      }}
      onClick={(event) => {
        const target = event.target;
        const form = event.currentTarget;
        if (target instanceof HTMLInputElement && target === wasCheckedCategory.current) {
          const all = form.querySelector<HTMLInputElement>('input[name="category"][value=""]');
          if (all) all.checked = true;
          wasCheckedCategory.current = null;
          submit(form);
        }
      }}
      onChange={(event) => {
        const target = event.target;
        if (
          target instanceof HTMLInputElement &&
          (target.type === "search" || target.type === "number")
        ) {
          return; // applied on blur or Enter instead
        }
        submit(event.currentTarget);
      }}
      onBlur={(event) => {
        const target = event.target;
        if (
          target instanceof HTMLInputElement &&
          (target.type === "search" || target.type === "number") &&
          target.value !== target.defaultValue
        ) {
          submit(event.currentTarget);
        }
      }}
      onKeyDown={(event) => {
        const target = event.target;
        if (
          event.key === "Enter" &&
          target instanceof HTMLInputElement &&
          target.type !== "submit"
        ) {
          event.preventDefault();
          submit(event.currentTarget);
        }
      }}
    >
      {children}
    </form>
  );
}

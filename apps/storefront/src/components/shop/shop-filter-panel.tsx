"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

interface SortLink {
  label: string;
  href: string;
  active: boolean;
}

/**
 * Desktop: the filters are a permanent sidebar. Phones: a sticky bottom bar opens the filters
 * and the sort list as sheets.
 */
export function ShopFilterPanel({
  activeCount,
  sortLinks,
  children,
}: {
  activeCount: number;
  sortLinks: SortLink[];
  children: ReactNode;
}) {
  const [sheet, setSheet] = useState<"filter" | "sort" | null>(null);

  useEffect(() => {
    if (!sheet) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSheet(null);
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [sheet]);

  const close = () => {
    setSheet(null);
  };

  return (
    <>
      <div className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-2 border-t border-line bg-cream shadow-[0_-4px_16px_rgba(56,37,29,0.08)] lg:hidden">
        <button
          type="button"
          onClick={() => {
            setSheet("filter");
          }}
          aria-expanded={sheet === "filter"}
          className="py-4 text-[13px] tracking-[0.18em] text-brown uppercase"
        >
          Filter{activeCount > 0 ? ` (${activeCount})` : ""}
        </button>
        <button
          type="button"
          onClick={() => {
            setSheet("sort");
          }}
          aria-expanded={sheet === "sort"}
          className="border-l border-line py-4 text-[13px] tracking-[0.18em] text-brown uppercase"
        >
          Sort
        </button>
      </div>

      {sheet === "filter" ? (
        <button
          type="button"
          aria-label="Close filters"
          className="fixed inset-0 z-40 bg-brown/40 lg:hidden"
          onClick={close}
        />
      ) : null}

      <aside
        role={sheet === "filter" ? "dialog" : undefined}
        aria-modal={sheet === "filter" ? true : undefined}
        aria-label="Filters"
        className={
          sheet === "filter"
            ? "fixed inset-x-0 bottom-0 z-50 max-h-[85vh] overflow-y-auto rounded-t-2xl bg-cream p-6 lg:z-auto lg:max-h-none lg:overflow-visible lg:rounded-none lg:bg-transparent lg:p-0 lg:block lg:sticky lg:top-36 lg:self-start lg:max-h-[calc(100vh-9rem)] lg:overflow-y-auto"
            : "hidden lg:block lg:sticky lg:top-36 lg:self-start lg:max-h-[calc(100vh-9rem)] lg:overflow-y-auto"
        }
      >
        <div className="mb-6 flex items-center justify-between lg:hidden">
          <span className="font-serif text-xl text-brown">Filters</span>
          <button
            type="button"
            onClick={close}
            className="text-[13px] tracking-[0.18em] text-brown uppercase"
          >
            Close
          </button>
        </div>
        {children}
      </aside>

      {sheet === "sort" ? (
        <div
          className="fixed inset-0 z-50 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Sort"
        >
          <button
            type="button"
            aria-label="Close sort"
            className="absolute inset-0 bg-brown/40"
            onClick={close}
          />
          <div className="absolute inset-x-0 bottom-0 rounded-t-2xl bg-cream p-6">
            <div className="mb-4 flex items-center justify-between">
              <span className="font-serif text-xl text-brown">Sort by</span>
              <button
                type="button"
                onClick={close}
                className="text-[13px] tracking-[0.18em] text-brown uppercase"
              >
                Close
              </button>
            </div>
            <ul>
              {sortLinks.map((link) => (
                <li key={link.label} className="border-b border-line/70">
                  <Link
                    href={link.href}
                    onClick={close}
                    aria-current={link.active ? "true" : undefined}
                    className={`flex justify-between py-4 text-base ${link.active ? "font-semibold text-brown" : "text-brown-soft"}`}
                  >
                    {link.label}
                    {link.active ? <span aria-hidden="true">✓</span> : null}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
    </>
  );
}

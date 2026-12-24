import Image from "next/image";
import Link from "next/link";

import type { StorePublicSettings } from "@/lib/store/queries";
import { HeaderActions } from "./header-counts";
import { HeaderSearch } from "./header-search";
import type { CategoryNode } from "@/lib/api/types";
import { MobileMenu } from "./mobile-menu";

type NavLink = { label: string; href: string };

const NAV_LINKS: NavLink[] = [
  { label: "Shop all", href: "/shop" },
  { label: "Rings", href: "/shop?category=rings" },
  { label: "Earrings", href: "/shop?category=earrings" },
  { label: "Pendants", href: "/shop?category=pendants" },
  { label: "Bracelets", href: "/shop?category=bracelets" },
  { label: "Anklets", href: "/shop?category=anklets" },
  { label: "Combo sets", href: "/shop?category=combo-sets" },
];

/**
 * Store header. Desktop: logo, search and actions in one row, with the category row beneath.
 * Mobile: menu button, logo and actions, with search on its own row.
 */
export function SiteHeader({
  brand,
  categories,
}: {
  brand: StorePublicSettings["brand"];
  categories: CategoryNode[];
}) {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-cream/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 sm:px-6 md:gap-8 md:py-3">
        <MobileMenu categories={categories} />

        <Link
          href="/"
          aria-label={`${brand.name} home`}
          className="shrink-0 font-serif text-xl tracking-[0.3em] text-brown md:text-2xl md:tracking-[0.35em]"
        >
          {brand.logoUrl ? (
            <span className="relative block h-9 w-32">
              <Image
                src={brand.logoUrl}
                alt={brand.name}
                fill
                sizes="128px"
                className="object-contain object-left"
              />
            </span>
          ) : (
            brand.name
          )}
        </Link>

        <HeaderSearch className="hidden min-w-0 md:block md:mx-auto md:w-full md:max-w-md md:flex-1" />

        {/* Wraps onto its own line on very narrow screens (for example at high browser zoom) instead of overflowing. */}
        <div className="ml-auto shrink-0">
          <HeaderActions />
        </div>
      </div>

      <div className="px-4 pb-3 md:hidden">
        <HeaderSearch />
      </div>

      <nav aria-label="Categories" className="hidden border-t border-line md:block">
        <ul className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-10 gap-y-2 px-6 py-3.5 text-[14px] tracking-wide text-brown-soft">
          {NAV_LINKS.map((link) => (
            <li key={link.href}>
              <Link href={link.href} className="transition-colors hover:text-gold-deep">
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}

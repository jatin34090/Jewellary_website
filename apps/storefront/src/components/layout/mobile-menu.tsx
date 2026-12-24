"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import type { CategoryNode } from "@/lib/api/types";

import { CloseIcon, MenuIcon, UserIcon } from "./header-icons";

/**
 * Phone menu drawer. A left rail lists "Shop all" and each top-level category; the right side
 * shows tiles for the selected rail item (its sub-categories, or the category itself).
 */
export function MobileMenu({ categories }: { categories: CategoryNode[] }) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string>("all");

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open]);

  const close = () => {
    setOpen(false);
  };

  const active = categories.find((node) => node.slug === selected);
  const tiles: CategoryNode[] = active
    ? active.children.length > 0
      ? active.children
      : [active]
    : categories;

  // Rendered through a portal into <body>: the header uses backdrop-blur, which would otherwise
  // trap the fixed overlay inside the header's height.
  const drawer = (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-cream md:hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Menu"
    >
      <div className="flex items-center justify-between px-6 pt-5 pb-4">
        <span className="font-serif text-2xl tracking-[0.25em] text-brown">VRINOOR</span>
        <button
          type="button"
          aria-label="Close menu"
          onClick={close}
          className="flex h-10 w-10 items-center justify-center text-brown"
        >
          <CloseIcon />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 border-t border-line">
        <nav
          aria-label="Categories"
          className="w-[38%] shrink-0 overflow-y-auto border-r border-line bg-cream-deep/60"
        >
          <ul>
            <RailItem
              label="Shop all"
              active={selected === "all"}
              onSelect={() => {
                setSelected("all");
              }}
            />
            {categories.map((node) => (
              <RailItem
                key={node.id}
                label={node.name}
                active={selected === node.slug}
                onSelect={() => {
                  setSelected(node.slug);
                }}
              />
            ))}
          </ul>
        </nav>

        <div className="min-w-0 flex-1 overflow-y-auto bg-cream-deep/40 p-3">
          <ul className="grid grid-cols-2 gap-3">
            {tiles.map((tile) => (
              <li key={tile.id}>
                <Link
                  href={`/shop?category=${tile.slug}`}
                  onClick={close}
                  className="flex flex-col items-center gap-3 bg-white p-3 text-center"
                >
                  <span className="relative block aspect-square w-full overflow-hidden bg-cream-deep">
                    {tile.imageUrl ? (
                      <Image
                        src={tile.imageUrl}
                        alt=""
                        fill
                        sizes="45vw"
                        className="object-cover"
                      />
                    ) : null}
                  </span>
                  <span className="font-serif text-[15px] leading-snug text-brown">
                    {tile.name}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 border-t border-line px-4 py-4 text-center text-[13px] text-brown">
        <Link href="/account" onClick={close} className="flex flex-col items-center gap-1">
          <UserIcon className="h-5 w-5" />
          My account
        </Link>
        <Link href="/wishlist" onClick={close} className="flex flex-col items-center gap-1">
          Wishlist
        </Link>
        <Link href="/bag" onClick={close} className="flex flex-col items-center gap-1">
          Bag
        </Link>
      </div>
    </div>
  );

  return (
    <>
      <button
        type="button"
        aria-label="Open menu"
        aria-expanded={open}
        onClick={() => {
          setOpen(true);
        }}
        className="flex h-11 w-11 items-center justify-center rounded-full text-brown transition-colors hover:text-gold-deep md:hidden"
      >
        <MenuIcon />
      </button>

      {open ? createPortal(drawer, document.body) : null}
    </>
  );
}

function RailItem({
  label,
  active,
  onSelect,
}: {
  label: string;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <li className="border-b border-line">
      <button
        type="button"
        aria-pressed={active}
        onClick={onSelect}
        className={`flex w-full items-center px-4 py-4 text-left font-serif text-[15px] transition-colors ${
          active ? "bg-cream font-semibold text-brown" : "text-brown-soft"
        }`}
      >
        {label}
      </button>
    </li>
  );
}

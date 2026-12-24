"use client";

import Link from "next/link";

import { bagStore, countItems } from "@/lib/bag/bag";
import { useLocalStore } from "@/lib/storage/use-local-store";
import { wishlistStore } from "@/lib/wishlist/wishlist";
import { BagIcon, HeartIcon, UserIcon } from "./header-icons";

const ICON_LINK =
  "relative flex h-11 w-11 items-center justify-center rounded-full text-brown transition-colors hover:text-gold-deep";

function Badge({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <span className="absolute top-1 right-0.5 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-gold-deep px-1 text-[10px] leading-none font-medium text-cream tabular-nums">
      {count}
    </span>
  );
}

/** Wishlist, account and bag icons. Counts start at zero on the server and fill in after hydration. */
export function HeaderActions() {
  const bag = useLocalStore(bagStore);
  const wishlist = useLocalStore(wishlistStore);

  return (
    <div className="flex items-center">
      <Link
        href="/wishlist"
        aria-label={`Wishlist, ${wishlist.length} items`}
        className={ICON_LINK}
      >
        <HeartIcon />
        <Badge count={wishlist.length} />
      </Link>
      <Link href="/account" aria-label="My account" className={`${ICON_LINK} hidden sm:flex`}>
        <UserIcon />
      </Link>
      <Link href="/bag" aria-label={`Bag, ${countItems(bag)} items`} className={ICON_LINK}>
        <BagIcon />
        <Badge count={countItems(bag)} />
      </Link>
    </div>
  );
}

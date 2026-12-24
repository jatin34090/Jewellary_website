"use client";

import { useRouter } from "next/navigation";
import { useState, type SyntheticEvent } from "react";

import { SearchIcon } from "./header-icons";

/** Search box that opens the shop with the query applied. */
export function HeaderSearch({ className = "" }: { className?: string }) {
  const router = useRouter();
  const [query, setQuery] = useState("");

  function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const term = query.trim();
    router.push(term ? `/shop?q=${encodeURIComponent(term)}` : "/shop");
  }

  return (
    <form role="search" onSubmit={submit} className={`relative ${className}`}>
      <label htmlFor="header-search" className="sr-only">
        Search jewellery
      </label>
      <input
        id="header-search"
        type="search"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
        }}
        placeholder="Search rings, earrings, pendants"
        className="h-11 w-full rounded-full border border-line bg-white/80 pr-12 pl-5 text-sm text-brown placeholder:text-muted focus:border-gold focus:outline-none"
      />
      <button
        type="submit"
        aria-label="Search"
        className="absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-brown-soft transition-colors hover:text-gold-deep"
      >
        <SearchIcon className="h-[18px] w-[18px]" />
      </button>
    </form>
  );
}

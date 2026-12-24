import Link from "next/link";

import type { Banner } from "@/lib/store/queries";
import { HeroCarousel } from "./hero-carousel";

/** Homepage hero. Live hero banners from the admin panel form a carousel; otherwise the default copy shows. */
export function Hero({ tagline, banners }: { tagline: string; banners: Banner[] }) {
  if (banners.length > 0) {
    return <HeroCarousel banners={banners} />;
  }

  return (
    <section className="relative isolate overflow-hidden bg-gradient-to-b from-ivory via-cream to-cream-deep">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-5 border border-gold/35 sm:inset-10"
      />
      <div className="relative mx-auto flex min-h-[72svh] max-w-4xl flex-col items-center justify-center px-8 py-24 text-center sm:py-28">
        <p className="eyebrow mb-6">A touch of elegance</p>
        <h1 className="font-serif text-5xl leading-[1.08] text-brown sm:text-6xl lg:text-7xl">
          Discover Your <span className="italic text-gold-deep">Noor</span>
        </h1>
        <span className="gold-rule mt-8" aria-hidden="true" />
        <p className="mt-8 max-w-md font-serif text-lg leading-relaxed text-brown-soft sm:text-xl">
          {tagline}
        </p>
        <div className="mt-12 flex w-full flex-col gap-4 sm:w-auto sm:flex-row">
          <Link
            href="/shop"
            className="inline-flex items-center justify-center bg-brown px-10 py-4 text-[13px] tracking-[0.2em] text-cream uppercase transition-colors hover:bg-brown-soft"
          >
            Shop the collection
          </Link>
          <Link
            href="/shop?sort=best_selling"
            className="inline-flex items-center justify-center border border-brown/40 px-10 py-4 text-[13px] tracking-[0.2em] text-brown uppercase transition-colors hover:border-brown"
          >
            Best sellers
          </Link>
        </div>
      </div>
    </section>
  );
}

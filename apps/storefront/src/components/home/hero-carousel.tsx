"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import type { Banner } from "@/lib/store/queries";

const AUTO_ADVANCE_MS = 6000;

/**
 * Homepage hero carousel. Shows every live hero banner from the admin panel, one at a time.
 * Auto-advances, pauses on hover and focus, and can be driven with the arrows and dots.
 */
export function HeroCarousel({ banners }: { banners: Banner[] }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = banners.length;
  const multiple = count > 1;

  const next = useCallback(() => {
    setIndex((current) => (current + 1) % count);
  }, [count]);

  const previous = useCallback(() => {
    setIndex((current) => (current - 1 + count) % count);
  }, [count]);

  useEffect(() => {
    if (!multiple || paused) return;
    const timer = window.setInterval(next, AUTO_ADVANCE_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [multiple, paused, next]);

  if (count === 0) return null;

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Featured collections"
      className="relative isolate overflow-hidden bg-brown"
      onMouseEnter={() => {
        setPaused(true);
      }}
      onMouseLeave={() => {
        setPaused(false);
      }}
      onFocus={() => {
        setPaused(true);
      }}
      onBlur={() => {
        setPaused(false);
      }}
    >
      <div className="relative min-h-[70svh]">
        {banners.map((banner, slide) => {
          const active = slide === index;
          const href = banner.linkUrl ?? "/shop";
          return (
            <div
              key={banner.id}
              aria-roledescription="slide"
              aria-label={`${slide + 1} of ${count}`}
              aria-hidden={!active}
              className={`absolute inset-0 transition-opacity duration-700 ${
                active ? "z-10 opacity-100" : "z-0 opacity-0"
              }`}
            >
              <Image
                src={banner.mobileImageUrl ?? banner.imageUrl}
                alt={active ? banner.title : ""}
                fill
                preload={slide === 0}
                sizes="100vw"
                className="object-cover md:hidden"
              />
              <Image
                src={banner.imageUrl}
                alt=""
                fill
                preload={slide === 0}
                sizes="100vw"
                className="hidden object-cover md:block"
                aria-hidden="true"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-brown/80 via-brown/30 to-transparent" />
              <div className="relative mx-auto flex min-h-[70svh] max-w-4xl flex-col items-center justify-end px-6 pt-24 pb-20 text-center text-cream">
                <h1 className="font-serif text-4xl leading-tight sm:text-6xl">{banner.title}</h1>
                {banner.subtitle ? (
                  <p className="mt-4 max-w-md font-serif text-lg sm:text-xl">{banner.subtitle}</p>
                ) : null}
                <Link
                  href={href}
                  tabIndex={active ? 0 : -1}
                  className="mt-8 inline-flex items-center justify-center rounded bg-cream px-8 py-4 text-sm tracking-[0.15em] text-brown uppercase transition-colors hover:bg-cream-deep"
                >
                  Shop now
                </Link>
              </div>
            </div>
          );
        })}
      </div>

      {multiple ? (
        <>
          <button
            type="button"
            aria-label="Previous slide"
            onClick={previous}
            className="absolute top-1/2 left-3 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-cream/80 text-brown transition-colors hover:bg-cream sm:left-6"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              aria-hidden="true"
            >
              <path d="M15 5l-7 7 7 7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <button
            type="button"
            aria-label="Next slide"
            onClick={next}
            className="absolute top-1/2 right-3 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-cream/80 text-brown transition-colors hover:bg-cream sm:right-6"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              aria-hidden="true"
            >
              <path d="M9 5l7 7-7 7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>

          <div className="absolute bottom-6 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2">
            {banners.map((banner, slide) => (
              <button
                key={banner.id}
                type="button"
                aria-label={`Show slide ${slide + 1}`}
                aria-current={slide === index ? "true" : undefined}
                onClick={() => {
                  setIndex(slide);
                }}
                className={`h-2 rounded-full transition-all ${
                  slide === index ? "w-8 bg-cream" : "w-2 bg-cream/50 hover:bg-cream/80"
                }`}
              />
            ))}
          </div>
        </>
      ) : null}
    </section>
  );
}

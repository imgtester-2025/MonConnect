"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { sceneShade } from "@/components/photo-background";
import { SeasonFall } from "@/components/site-theme";
import { Wave } from "@/components/wave";
import type { Slide } from "@/lib/home";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";

const interval = 7000;
const control = "flex h-11 w-11 items-center justify-center rounded-full text-white hover:bg-white/20";

function Icon({ d }: { d: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

/**
 * The homepage's opening photographs. The heading stays put while the views change behind it.
 * Moves on by itself unless the visitor pauses it, uses the arrows, or prefers reduced motion.
 */
export function HeroSlideshow({ slides, locale, t, children }: { slides: Slide[]; locale: Locale; t: Dictionary; children: React.ReactNode }) {
  const h = t.home;
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(false);
  // Later photos load only once the page is up, so they never slow the first one.
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setReady(true);
    setPlaying(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      if (!document.hidden) setCurrent((c) => (c + 1) % slides.length);
    }, interval);
    return () => clearInterval(timer);
  }, [playing, slides.length]);

  function go(step: number) {
    setPlaying(false);
    setCurrent((c) => (c + step + slides.length) % slides.length);
  }

  const slide = slides[current];
  const place = slide.place[locale];
  return (
    <section aria-label={h.slideshow} className="season-hero relative isolate overflow-hidden bg-sea-900">
      {slides.map((s, i) => (i === 0 || ready) && (
        // eslint-disable-next-line @next/next/no-img-element -- static export: images are pre-sized files
        <img key={s.key} src={s.src} srcSet={s.srcSet} sizes="100vw" alt="" decoding="async"
          loading={i === 0 ? "eager" : "lazy"} fetchPriority={i === 0 ? "high" : "low"}
          className={`absolute inset-0 -z-20 h-full w-full object-cover transition-opacity duration-1000 ${i === current ? "opacity-100" : "opacity-0"}`}
          style={{ objectPosition: s.position }} />
      ))}
      <div aria-hidden="true" className={`absolute inset-0 -z-10 ${sceneShade}`} />

      <SeasonFall />
      <div className="mx-auto flex min-h-[44rem] max-w-6xl flex-col justify-end px-4 pb-14 pt-64 sm:min-h-[min(82vh,50rem)] sm:pb-28 sm:pt-32">
        {children}
        <div className="mt-6 flex flex-col items-start gap-x-4 gap-y-2 text-white sm:mt-8 sm:flex-row sm:items-center">
          <div className="flex items-center rounded-full bg-sea-950/60 backdrop-blur">
            <button type="button" className={control} aria-label={h.slidePrevious} onClick={() => go(-1)}><Icon d="M15 5l-7 7 7 7" /></button>
            <button type="button" className={control} aria-label={playing ? h.slidePause : h.slidePlay} onClick={() => setPlaying((p) => !p)}>
              <Icon d={playing ? "M8 5v14M16 5v14" : "M7 5l12 7-12 7z"} />
            </button>
            <button type="button" className={control} aria-label={h.slideNext} onClick={() => go(1)}><Icon d="M9 5l7 7-7 7" /></button>
          </div>
          <div className="min-w-0 text-sm" aria-live={playing ? "off" : "polite"}>
            <p className="font-semibold">
              {slide.query ? <Link className="underline decoration-sun-400 decoration-2 underline-offset-4 hover:text-sun-300" href={`${href(locale, "places")}?q=${encodeURIComponent(slide.query)}`}>{place}</Link> : place}
              <span className="ml-2 font-normal text-white/90">{format(h.slideOf, { n: current + 1, total: slides.length })}</span>
            </p>
            <p className="text-xs text-white/90">
              {t.photos.photo}: <a className="underline" href={slide.credit.sourceUrl} target="_blank" rel="noopener noreferrer">{slide.credit.author}</a>
              {" · "}
              <a className="underline" href={slide.credit.licenseUrl} target="_blank" rel="license noopener noreferrer">{slide.credit.license}</a>
            </p>
          </div>
        </div>
      </div>
      <Wave className="absolute inset-x-0 -bottom-px z-0" />
    </section>
  );
}

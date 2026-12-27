"use client";

import { useEffect, useId, useRef, useState } from "react";
import { PhotoCreditLine, PhotoImage } from "@/components/content-photo";
import { historyPhoto } from "@/lib/content-photos";
import { format, type Dictionary } from "@/lib/i18n";
import { stepFrom, storyEras, storyMoments, type StoryThread } from "@/lib/learn-welsh";

/** The rail's measurements, in pixels. Every moment gets the same width, so it isn't to scale. */
const STEP = 148;
const HEIGHT = 236;
const waveY = (x: number) => 130 + 13 * Math.sin((x / STEP) * 1.15);
const eraTint = { ancient: "bg-white/5", princes: "bg-white/10", crown: "bg-white/5", industry: "bg-white/10", modern: "bg-white/5" };
const threads = ["all", "language", "wales"] as const;
const PREFIX = "#moment-";

function wavePath(width: number): string {
  let d = `M0 ${waveY(0).toFixed(1)}`;
  for (let x = 12; x < width; x += 12) d += `L${x} ${waveY(x).toFixed(1)}`;
  return `${d}L${width} ${waveY(width).toFixed(1)}`;
}

/**
 * Both stories on one line: a rail of moments to choose from, with a large picture and the story underneath.
 * Wales sits above the line and the language below it. Each moment has its own address.
 */
export function StoryTimeline({ t, checked }: { t: Dictionary; checked: string }) {
  const s = t.welsh.story;
  const l = s.timeline;
  const clip = useId();
  const [thread, setThread] = useState<(typeof threads)[number]>("all");
  const [current, setCurrent] = useState<string>(storyMoments[0].key);
  const rail = useRef<HTMLDivElement>(null);
  const eraBar = useRef<HTMLDivElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);

  const shown = storyMoments.filter((m) => thread === "all" || m.thread === thread);
  const keys = shown.map((m) => m.key);
  const at = Math.max(keys.indexOf(current as (typeof keys)[number]), 0);
  const moment = shown[at];
  const words = (m: { thread: StoryThread; key: string }) =>
    (s[m.thread] as Record<string, { when: string; title: string; body: string }>)[m.key];
  const w = words(moment);
  const photo = historyPhoto(moment.key);
  const caption = (l.pictures as Record<string, string>)[moment.key];
  const width = shown.length * STEP;
  const eras = storyEras.map((era) => ({ era, from: shown.findIndex((m) => m.era === era), count: shown.filter((m) => m.era === era).length })).filter((e) => e.count);

  // A shared link opens on its moment.
  useEffect(() => {
    const open = () => {
      const key = window.location.hash.startsWith(PREFIX) ? window.location.hash.slice(PREFIX.length) : "";
      if (!storyMoments.some((m) => m.key === key)) return;
      setThread("all");
      setCurrent(key);
      document.getElementById("timeline")?.scrollIntoView();
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);

  // Keeps the chosen moment, and its era, in the middle of their rows without moving the page.
  useEffect(() => {
    const box = rail.current;
    if (!box) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollTo({ left: at * STEP + STEP / 2 - box.clientWidth / 2, behavior: still ? "auto" : "smooth" });
    const bar = eraBar.current;
    const era = bar?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (bar && era) bar.scrollTo({ left: era.offsetLeft + era.offsetWidth / 2 - bar.clientWidth / 2, behavior: still ? "auto" : "smooth" });
  }, [at, thread]);

  const choose = (key: string) => {
    setCurrent(key);
    window.history.replaceState(window.history.state, "", `${PREFIX}${key}`);
  };
  const step = (by: number) => choose(stepFrom(keys, moment.key, by));
  const choices = (next: (typeof threads)[number]) => {
    setThread(next);
    if (next === "all" || moment.thread === next) return;
    // Stay near the same point in time when the chosen moment is on the other line.
    const near = storyMoments.filter((m) => m.thread === next).sort((a, b) => Math.abs(a.year - moment.year) - Math.abs(b.year - moment.year))[0];
    choose(near.key);
  };

  const round = "inline-flex h-12 w-12 items-center justify-center rounded-full bg-sun-400 text-2xl font-bold text-sea-900 hover:bg-sun-300 disabled:cursor-default disabled:bg-white/20 disabled:text-white/50";
  return (
    <section id="timeline" aria-labelledby="timeline-heading" className="scroll-mt-4 overflow-hidden rounded-3xl bg-sea-950 text-white shadow-lg" data-timeline>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 p-5 sm:px-8 sm:pt-7">
        <h2 id="timeline-heading" className="text-2xl text-white sm:text-3xl">{l.title}</h2>
        <div role="group" aria-label={l.show} className="flex flex-wrap gap-2">
          {threads.map((k) => (
            <button key={k} type="button" aria-pressed={thread === k} onClick={() => choices(k)}
              className={`min-h-11 rounded-full px-4 py-2 font-semibold ${thread === k ? "bg-white text-sea-900" : "text-white ring-1 ring-white/50 hover:bg-white/15"}`}>
              {k !== "all" && <span aria-hidden="true" className={`mr-2 inline-block h-3 w-3 rounded-full ${k === "language" ? "bg-sun-400" : "bg-mint-300"}`} />}
              {l[k]}
            </button>
          ))}
        </div>
      </div>

      <div ref={eraBar} className="relative flex gap-1 overflow-x-auto border-t border-white/15 px-3 pt-3 sm:gap-2 sm:px-8" role="group" aria-label={l.jump}>
        {eras.map((e) => (
          <button key={e.era} type="button" onClick={() => choose(shown[e.from].key)} aria-pressed={moment.era === e.era}
            className={`min-h-11 shrink-0 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold ${moment.era === e.era ? "bg-white/20" : "text-sea-100 hover:bg-white/10"}`}>{l.eras[e.era]}</button>
        ))}
      </div>

      <div ref={rail} className="relative mt-2 overflow-x-auto pb-3" data-rail
        onKeyDown={(e) => {
          const by = { ArrowRight: 1, ArrowLeft: -1, End: shown.length, Home: -shown.length }[e.key];
          if (!by) return;
          e.preventDefault();
          const key = stepFrom(keys, moment.key, by);
          choose(key);
          rail.current?.querySelector<HTMLElement>(`[data-stop="${key}"]`)?.focus({ preventScroll: true });
        }}>
        <div className="relative mx-auto" style={{ width, height: HEIGHT }}>
          {eras.map((e) => (
            <div key={e.era} aria-hidden="true" className={`absolute inset-y-0 ${eraTint[e.era]}`} style={{ left: e.from * STEP, width: e.count * STEP }} />
          ))}
          <svg aria-hidden="true" className="absolute inset-0" width={width} height={HEIGHT}>
            <clipPath id={clip}><rect x="0" y="0" height={HEIGHT} width={width} style={{ transform: `scaleX(${(at + 0.5) / shown.length})`, transition: "transform 0.45s ease-out" }} /></clipPath>
            <path d={wavePath(width)} fill="none" stroke="var(--color-sea-700)" strokeWidth="5" />
            <path d={wavePath(width)} fill="none" stroke="var(--color-sun-400)" strokeWidth="5" clipPath={`url(#${clip})`} />
          </svg>
          <ol aria-label={l.title}>
            {shown.map((m, i) => {
              const on = i === at;
              const y = waveY((i + 0.5) * STEP);
              const above = m.thread === "wales";
              return (
                <li key={m.key} className="absolute inset-y-0" style={{ left: i * STEP, width: STEP }}>
                  <button type="button" data-stop={m.key} tabIndex={on ? 0 : -1} aria-current={on ? "true" : undefined} onClick={() => choose(m.key)}
                    className="group absolute inset-0 text-center focus-visible:-outline-offset-4">
                    <span className={`absolute inset-x-1.5 flex flex-col ${above ? "justify-end" : ""}`} style={above ? { top: 4, height: y - 30 } : { top: y + 24 }}>
                      <span className={`font-display text-base font-semibold leading-tight ${above ? "text-mint-300" : "text-sun-300"}`}>{words(m).when}</span>
                      <span className={`mt-0.5 text-sm leading-tight group-hover:underline ${on ? "font-bold text-white" : "text-sea-100"}`}>{words(m).title}</span>
                    </span>
                    <span aria-hidden="true" style={{ top: y, left: STEP / 2 }}
                      className={`absolute h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 transition-transform group-hover:scale-125 ${above ? "border-mint-300" : "border-sun-400"} ${on ? "scale-150 bg-white" : "bg-sea-950"}`} />
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      </div>

      <p className="px-5 pb-4 pt-1 text-xs text-sea-100 sm:px-8">{l.note}</p>

      <div className="grid lg:grid-cols-[1.1fr_1fr]"
        onTouchStart={(e) => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
        onTouchEnd={(e) => {
          if (!touch.current) return;
          const dx = e.changedTouches[0].clientX - touch.current.x;
          if (Math.abs(dx) > 50 && Math.abs(dx) > 2 * Math.abs(e.changedTouches[0].clientY - touch.current.y)) step(dx < 0 ? 1 : -1);
          touch.current = null;
        }}>
        <figure className="relative h-60 overflow-hidden bg-sea-900 sm:h-96 lg:h-[27rem]">
          {photo && (
            <div key={moment.key} className="moment-in absolute inset-0">
              <PhotoImage photo={photo} alt="" sizes="(min-width: 1024px) 38rem, 100vw" eager={at === 0} />
            </div>
          )}
          <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-sea-950 via-sea-950/80 to-transparent px-5 pb-3 pt-10 text-sm sm:px-8">
            <span className="block font-semibold">{caption}</span>
            {photo && <PhotoCreditLine photo={photo} t={t} className="text-xs text-sea-100" />}
          </figcaption>
        </figure>

        <div className="flex min-h-[23rem] flex-col p-5 sm:min-h-0 sm:p-8">
          <div key={moment.key} className="moment-in" aria-live="polite" data-moment={moment.key}>
            <p className={`text-sm font-semibold ${moment.thread === "language" ? "text-sun-300" : "text-mint-300"}`}>{l[moment.thread]}</p>
            <p className="mt-1 font-display text-3xl font-semibold leading-tight sm:text-5xl">{w.when}</p>
            <h3 className="mt-3 text-xl font-bold text-white sm:text-2xl">{w.title}</h3>
            <p className="mt-2 text-lg text-sea-50">{w.body}</p>
            <p className="mt-3 text-xs text-sea-100">
              <a className="underline" href={moment.source.url} target="_blank" rel="noopener noreferrer">{format(s.source, { source: moment.source.name, date: checked })}</a>
            </p>
          </div>
          <div className="mt-auto flex items-center gap-4 pt-5">
            <button type="button" className={round} aria-label={l.previous} disabled={at === 0} onClick={() => step(-1)}><span aria-hidden="true">←</span></button>
            <button type="button" className={round} aria-label={l.next} disabled={at === shown.length - 1} onClick={() => step(1)}><span aria-hidden="true">→</span></button>
            <p className="text-sm text-sea-100">{format(l.count, { at: at + 1, total: shown.length })}</p>
          </div>
        </div>
      </div>
    </section>
  );
}

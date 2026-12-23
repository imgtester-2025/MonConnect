"use client";

import { Handjet } from "next/font/google";
import type { ReactNode } from "react";
import { format, type Dictionary } from "@/lib/i18n";
import type { Departure } from "@/lib/travel";

// Dot-style lettering with the full Welsh alphabet. Used for the large words only; the small print stays in the site's font.
const dots = Handjet({ subsets: ["latin", "latin-ext"], weight: "600", display: "swap" });
export const boardText = `${dots.className} board-text`;

/** The dark panel shared by the train and bus boards: a title bar with the island's time, then rows. */
export function BoardPanel({ title, note, now, head, columns, children }: {
  title: string; note: ReactNode; now: number; head: string[]; columns: string; children: ReactNode;
}) {
  const time = new Date(now).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
  return (
    <div className="board mt-3 overflow-hidden rounded-xl bg-sea-950 text-white ring-4 ring-sea-900">
      <div className="flex items-start justify-between gap-4 bg-sea-900 px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <p className={`${boardText} text-3xl leading-none text-white`}>{title}</p>
          <div className="mt-1.5 text-sm text-sea-100">{note}</div>
        </div>
        <p className={`${boardText} text-4xl leading-none text-sun-400`}>{time}</p>
      </div>
      <div aria-hidden="true" className={`hidden gap-x-4 px-5 pt-3 text-sm font-semibold text-sea-100 sm:grid ${columns}`}>
        {head.map((h, i) => <span key={h} className={i === head.length - 1 ? "text-right" : ""}>{h}</span>)}
      </div>
      <ul className="divide-y divide-sea-800 px-4 sm:px-5">{children}</ul>
    </div>
  );
}

export const trainColumns = "sm:grid-cols-[5rem_1fr_5rem_11rem]";
export const busColumns = "sm:grid-cols-[5rem_1fr_15rem]";

/** One train. Late and cancelled trains get a solid block and words, never colour alone. */
export function TrainRow({ d, t }: { d: Departure; t: Dictionary }) {
  const tr = t.travel.trains;
  const status = d.cancelled ? tr.cancelled : d.expected === "On time" ? tr.onTime : d.expected === "Delayed" ? tr.delayed : `${tr.expected} ${d.expected}`;
  const tone = d.cancelled ? "rounded-md bg-coral-500 px-2 py-0.5 text-sea-950" : d.delayed ? "rounded-md bg-sun-400 px-2 py-0.5 text-sea-950" : "text-mint-300";
  return (
    <li className={`board-row grid grid-cols-[4.25rem_1fr] items-start gap-x-3 py-3 sm:gap-x-4 ${trainColumns}`} data-departure>
      <span className={`${boardText} text-3xl leading-8 text-sun-400 ${d.cancelled ? "line-through decoration-2" : ""}`}>{d.scheduled}</span>
      <span className="min-w-0">
        <span className={`${boardText} block text-3xl leading-8 text-sun-400`}>{d.destination}</span>
        <span className="block text-sm text-sea-100">{[d.via, d.operator].filter(Boolean).join(" · ")}</span>
      </span>
      {/* On a phone the status comes first, with the platform beside it; on a computer each has its own column. */}
      <span className="col-start-2 mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 sm:contents">
        <span className="sm:order-2 sm:text-right"><span className={`${boardText} inline-block text-2xl leading-7 ${tone}`}>{status}</span></span>
        <span className={`text-base text-white sm:order-1 ${d.platform ? "" : "hidden sm:block"}`}>
          {d.platform && <><span className="sm:sr-only">{tr.platform} </span><span className={`${boardText} text-2xl leading-7 sm:text-3xl sm:leading-8`}>{d.platform}</span></>}
        </span>
      </span>
      {d.reason && <span className="order-3 col-start-2 mt-2 text-base font-semibold text-white sm:col-end-5">{d.reason}</span>}
      {d.calling_at.length > 0 && (
        <details className="order-4 col-start-2 mt-1 text-sm sm:col-end-5">
          <summary className="w-fit cursor-pointer py-1 font-semibold text-white underline decoration-sea-100 underline-offset-4">{format(tr.stops, { count: d.calling_at.length })}</summary>
          <p className="pb-1 text-base leading-relaxed text-white">{d.calling_at.join(", ")}</p>
        </details>
      )}
    </li>
  );
}

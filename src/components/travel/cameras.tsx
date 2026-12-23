"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Notice } from "@/components/auth/field";
import type { Dictionary, Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";
import { linkText, trafficCamerasUrl, type TravelLink } from "@/lib/travel";

const button = "inline-block rounded-md bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800";

/** The Travel page's way in to the traffic cameras. */
export function TrafficCameraLink({ locale, t }: { locale: Locale; t: Dictionary }) {
  const c = t.travel.cameras;
  return (
    <section id="cameras" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:p-6" aria-labelledby="cameras-heading">
      <div>
        <h2 id="cameras-heading" className="text-xl font-bold text-sea-900">{c.traffic}</h2>
        <p className="mt-1 text-slate-700">{c.trafficIntro}</p>
      </div>
      <Link href={`${href(locale, "cameras")}#traffic`} className={button}>{c.view}</Link>
    </section>
  );
}

/** Live Cameras: each opens on the website that hosts it; no pictures are copied here. */
export function CamerasPage({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const c = t.travel.cameras;
  // A failed load must never read as "no cameras".
  const [links, setLinks] = useState<TravelLink[] | "failed" | null>(null);
  useEffect(() => {
    if (!supabase) return;
    void supabase.from("travel_links").select("id, category, title_en, title_cy, description_en, description_cy, url")
      .in("category", ["traffic_camera", "webcam"]).eq("active", true).order("sort")
      .then(({ data, error }) => setLinks(error ? "failed" : (data as TravelLink[])));
  }, [supabase]);

  if (!supabase) return <Notice tone="info">{t.travel.unavailable}</Notice>;
  const list = Array.isArray(links) ? links : [];
  const webcams = list.filter((l) => l.category === "webcam");
  const traffic = list.filter((l) => l.category === "traffic_camera");
  return (
    <div className="space-y-10">
      {links === null && <p className="text-slate-600">{t.travel.loading}</p>}
      {links === "failed" && <Notice tone="error">{c.failed}</Notice>}
      {Array.isArray(links) && links.length === 0 && <Notice tone="info">{c.unavailable}</Notice>}
      {webcams.length > 0 && (
        <section aria-labelledby="webcams-heading">
          <h2 id="webcams-heading" className="text-2xl font-bold text-sea-900">{c.webcams}</h2>
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {webcams.map((l) => {
              const { title, description } = linkText(l, locale);
              return (
                <li key={l.id} className="flex flex-col rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-200" data-webcam>
                  <h3 className="text-lg font-bold text-sea-900">{title}</h3>
                  {description && <p className="mt-1 text-slate-700">{description}</p>}
                  <p className="mt-1 text-sm text-slate-600">{new URL(l.url).hostname.replace(/^www\./, "")}</p>
                  <div className="mt-auto pt-4">
                    <a href={l.url} target="_blank" rel="noopener noreferrer" className={button}>
                      {c.open}<span className="sr-only">: {title} {c.newTab}</span>
                    </a>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <section id="traffic" className="scroll-mt-4 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:p-6" aria-labelledby="traffic-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="traffic-heading" className="text-2xl font-bold text-sea-900">{c.traffic}</h2>
            <p className="mt-1 text-slate-700">{c.trafficIntro}</p>
          </div>
          <a href={trafficCamerasUrl[locale]} target="_blank" rel="noopener noreferrer" className={button}>
            {c.all}<span className="sr-only"> {c.newTab}</span>
          </a>
        </div>
        {traffic.length > 0 && (
          <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {traffic.map((l) => {
              const { title, description } = linkText(l, locale);
              return (
                <li key={l.id}>
                  <a href={l.url} target="_blank" rel="noopener noreferrer" data-camera
                    className="block h-full rounded-lg p-3 ring-1 ring-slate-200 hover:ring-teal-600 focus-visible:ring-2 focus-visible:ring-teal-600">
                    <span className="block font-semibold text-sea-900">{title}<span className="sr-only"> {c.newTab}</span></span>
                    {description && <span className="block text-sm text-slate-600">{description}</span>}
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <p className="text-sm text-slate-600">{c.note}</p>
    </div>
  );
}

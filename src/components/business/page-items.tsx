"use client";

import { useState } from "react";
import { businessImageUrl } from "@/components/business/shared";
import { IllustrativePhoto, PhotoCreditLine } from "@/components/content-photo";
import { groupItems, type ListConfig, type PageItem } from "@/lib/business/layouts";
import type { ContentPhoto } from "@/lib/content-photos";
import { format, type Dictionary } from "@/lib/i18n";
import { getSupabase } from "@/lib/supabase/client";

export function ExampleBadge({ t }: { t: Dictionary }) {
  return <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-amber-900">{t.business.layouts.exampleBadge}</span>;
}

const stockTone = { in_stock: "bg-teal-100 text-teal-800", made_to_order: "bg-sea-100 text-sea-800", out_of_stock: "bg-slate-100 text-slate-700" };

/** The details a tailored page adds: stock, length, sleeps, dietary labels and what's included. */
export function ItemExtras({ item, t }: { item: PageItem; t: Dictionary }) {
  const s = t.business.tailored;
  const tag = "rounded px-1.5 py-0.5 text-xs font-semibold";
  return (
    <>
      {(item.availability || item.duration_text || item.sleeps || item.dietary.length > 0) && (
        <p className="mt-1 flex flex-wrap gap-1">
          {item.availability && <span className={`${tag} ${stockTone[item.availability]}`}>{s.availabilities[item.availability]}</span>}
          {item.duration_text && <span className={`${tag} bg-sea-100 text-sea-800`}>{item.duration_text}</span>}
          {item.sleeps && <span className={`${tag} bg-sea-100 text-sea-800`}>{format(s.sleepsCount, { count: item.sleeps })}</span>}
          {item.dietary.map((d) => <span key={d} className={`${tag} bg-teal-100 text-teal-800`}>{s.dietaryTags[d]}</span>)}
        </p>
      )}
      {item.features.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm text-slate-700">
          {item.features.map((f, i) => (
            <li key={i} className="flex gap-2"><span aria-hidden="true" className="text-teal-700">✓</span><span className="min-w-0 break-words">{f}</span></li>
          ))}
        </ul>
      )}
    </>
  );
}

interface Props {
  items: PageItem[];
  view: ListConfig["view"];
  title: string;
  t: Dictionary;
  /** Named in the page for tests and styling: the layout, or the list on a tailored page. */
  kind: string;
  note?: string;
  /** Headings for sections (menus), or categories to choose from on a tailored page. */
  grouped: boolean;
  /** Shows the extra details and the category buttons. */
  tailored?: boolean;
  sample?: boolean;
  standIns?: ContentPhoto[];
  onAsk?: (name: string) => void;
}

/** One list on a business page: photo cards, plain rows, or packages side by side. */
export function PageItems({ items, view, title, t, kind, note, grouped, tailored = false, sample = false, standIns, onAsk }: Props) {
  const supabase = getSupabase()!;
  const [chosen, setChosen] = useState<string | null>(null);
  const s = t.business.tailored;
  const groups = grouped ? groupItems(items) : [{ section: null, items }];
  const categories = groups.map((g) => g.section).filter((x): x is string => x !== null);
  const pick = tailored && view === "cards" && categories.length > 1;
  const active = pick && chosen !== null && categories.includes(chosen) ? chosen : null;
  const shown = active ? groups.filter((g) => g.section === active) : groups;

  const badge = sample ? <ExampleBadge t={t} /> : null;
  const price = (i: PageItem, className = "shrink-0 max-w-[50%] text-right") => i.price_text && <p className={`font-semibold text-teal-700 ${className}`}>{i.price_text}</p>;
  const ask = (i: PageItem) => onAsk && (
    <button type="button" onClick={() => onAsk(i.name)} aria-label={format(s.askAbout, { name: i.name })}
      className="mt-2 text-sm font-semibold text-teal-700 underline">{s.ask}</button>
  );
  const text = (i: PageItem) => (
    <div className="min-w-0">
      <p className="break-words font-semibold">{i.name} {badge}</p>
      {i.description && <p className="break-words text-sm text-slate-600">{i.description}</p>}
      {tailored && <ItemExtras item={i} t={t} />}
      {ask(i)}
    </div>
  );

  const row = (i: PageItem) => (
    <li key={i.id} className="flex gap-3 py-3">
      {tailored && i.image_path && (
        // eslint-disable-next-line @next/next/no-img-element -- business photo from storage
        <img src={businessImageUrl(supabase, i.image_path)} alt="" loading="lazy" className="h-20 w-20 shrink-0 rounded object-cover" />
      )}
      <div className="flex min-w-0 flex-1 justify-between gap-3">{text(i)}{price(i)}</div>
    </li>
  );
  const card = (i: PageItem, n: number) => {
    const stand = standIns?.[n % standIns.length];
    return (
      <li key={i.id} className="overflow-hidden rounded-lg ring-1 ring-slate-200">
        {i.image_path ? (
          // eslint-disable-next-line @next/next/no-img-element -- business photo from storage
          <img src={businessImageUrl(supabase, i.image_path)} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover" />
        ) : stand ? (
          <>
            <IllustrativePhoto photo={stand} t={t} className="aspect-[4/3] w-full" sizes="(min-width: 640px) 22rem, 100vw" />
            <PhotoCreditLine photo={stand} t={t} className="block truncate px-3 pt-1 text-[11px] text-slate-500" />
          </>
        ) : null}
        <div className="flex justify-between gap-3 p-3">{text(i)}{price(i)}</div>
      </li>
    );
  };
  const pack = (i: PageItem) => (
    <li key={i.id} className={`flex flex-col rounded-xl p-4 ${i.featured ? "bg-teal-50 ring-2 ring-teal-600" : "ring-1 ring-slate-200"}`} data-featured={i.featured || undefined}>
      {i.featured && <p className="mb-1"><span className="rounded bg-teal-600 px-1.5 py-0.5 text-xs font-semibold text-white">{s.featuredBadge}</span></p>}
      <p className="break-words text-lg font-bold text-sea-900">{i.name}</p>
      {price(i, "mt-1 text-xl")}
      {i.description && <p className="mt-1 break-words text-sm text-slate-600">{i.description}</p>}
      <ItemExtras item={i} t={t} />
      <div className="mt-auto pt-1">{ask(i)}</div>
    </li>
  );

  const list = (group: PageItem[]) =>
    view === "packages" ? <ul className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{group.map(pack)}</ul>
    : view === "cards" ? <ul className="mt-3 grid gap-3 sm:grid-cols-2">{group.map(card)}</ul>
    : <ul className="divide-y divide-slate-100">{group.map(row)}</ul>;

  const chip = "rounded-full border px-3 py-1 text-sm font-medium aria-pressed:border-teal-600 aria-pressed:bg-teal-600 aria-pressed:text-white border-slate-300 bg-white text-slate-800";
  return (
    <section className={`rounded-xl bg-white p-5 shadow-sm ${sample ? "border-2 border-dashed border-amber-300" : ""}`} data-layout={kind} data-sample={sample || undefined}>
      <h2 className="text-xl font-bold text-sea-900">{title}</h2>
      {note && <p className="mt-1 text-sm text-slate-600">{note}</p>}
      {pick && (
        <div role="group" aria-label={s.filterLabel} className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={chip} aria-pressed={active === null} onClick={() => setChosen(null)}>{s.all}</button>
          {categories.map((x) => <button key={x} type="button" className={chip} aria-pressed={active === x} onClick={() => setChosen(x)}>{x}</button>)}
        </div>
      )}
      <div className="mt-2 space-y-5">
        {shown.map((g) => (
          <div key={g.section ?? "_"}>
            {g.section && <h3 className="border-b border-slate-200 pb-1 font-semibold text-sea-800">{g.section}</h3>}
            {list(g.items)}
          </div>
        ))}
      </div>
      {tailored && items.some((i) => i.dietary.length > 0) && <p className="mt-3 text-xs text-slate-600">{s.dietaryNote}</p>}
    </section>
  );
}

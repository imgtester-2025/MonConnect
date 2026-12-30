"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonSecondary, card, useFeedback } from "@/components/admin/ui";
import { format } from "@/lib/i18n";
import type { PlaceType } from "@/lib/places";
import { href } from "@/lib/routes";
import type { LinkClicks } from "@/lib/visits";

const ranges = ["7", "30", "90", "365"] as const;
type Range = (typeof ranges)[number];
const kinds = ["website", "booking", "advert"] as const;

const heading = "text-lg text-sea-900";
const number = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 1 });

interface Row { key: string; name: string; to?: string; note: string; total: number }

/** Clicks from the site to businesses' own websites, by type of business and by business. */
export function Clicks() {
  const { supabase, t, locale } = useAdmin();
  const c = t.visitors.clicks;
  const [range, setRange] = useState<Range>("30");
  const [loaded, setLoaded] = useState<{ range: Range; stats: LinkClicks } | null>(null);
  const feedback = useFeedback(t);

  useEffect(() => {
    let current = true;
    void supabase.rpc("admin_link_clicks", { p_days: Number(range) }).then(({ data, error }) => {
      if (!current) return;
      if (error) return feedback.fail(error);
      feedback.clear();
      setLoaded({ range, stats: data as LinkClicks });
    });
    return () => { current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, range]);

  if (!loaded) return feedback.node ?? <p className="text-slate-600">{t.admin.common.loading}</p>;

  const { stats } = loaded;
  const typeName = (en: string | null, cy: string | null, place: PlaceType | null) =>
    (place ? t.places.types[place] : locale === "cy" ? cy || en : en) ?? c.other;
  const listed = (n: number, total: number) =>
    n === 0 ? c.listedNone : n === 1 ? c.listedOne : format(c.listed, { count: number(n), average: number(total / n) });
  const types: Row[] = stats.types.map((r) => {
    const name = typeName(r.name_en, r.name_cy, r.place_type);
    return { key: `${r.place_type ?? "business"}-${r.name_en}`, name, note: listed(r.listed, r.total), total: r.total };
  });
  const businesses: Row[] = stats.businesses.map((r) => ({
    key: r.place_id ?? r.slug ?? r.name,
    name: r.name,
    to: r.place_id ? `${href(locale, "place")}?id=${r.place_id}` : r.slug ? `${href(locale, "business")}?slug=${r.slug}` : undefined,
    note: typeName(r.type_en, r.type_cy, r.place_type),
    total: r.total,
  }));

  return (
    <div className="space-y-6" data-link-clicks>
      {feedback.node}
      <p className="max-w-prose text-slate-700">{c.intro}</p>
      <div role="group" aria-label={t.visitors.range} className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-slate-600">{t.visitors.range}</span>
        {ranges.map((r) => (
          <button key={r} type="button" aria-pressed={range === r} onClick={() => setRange(r)}
            className={`${buttonSecondary} aria-pressed:border-sea-900 aria-pressed:bg-sea-900 aria-pressed:text-white`}>
            {c.ranges[r]}
          </button>
        ))}
      </div>

      <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {[{ label: c.total, n: stats.total }, ...kinds.map((k) => ({ label: c.kinds[k], n: stats.kinds[k] ?? 0 }))].map((x) => (
          <div key={x.label} className={card}>
            <dt className="text-sm font-semibold text-slate-600">{x.label}</dt>
            <dd className="text-2xl font-bold tabular-nums text-sea-900">{number(x.n)}</dd>
          </div>
        ))}
      </dl>

      <div className="grid items-start gap-4 md:grid-cols-2">
        <section aria-labelledby="clicks-types" className={card}>
          <h2 id="clicks-types" className={heading}>{c.types}</h2>
          <Bars rows={types} empty={c.none} />
        </section>
        <section aria-labelledby="clicks-businesses" className={card}>
          <h2 id="clicks-businesses" className={heading}>{c.businesses}</h2>
          {businesses.length === 50 && <p className="text-sm text-slate-500">{c.businessesNote}</p>}
          <Bars rows={businesses} empty={c.none} />
        </section>
      </div>

      <section aria-labelledby="clicks-about" className={card}>
        <h2 id="clicks-about" className={heading}>{t.visitors.about}</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-700">
          <li>{stats.since
            ? format(c.since, { date: new Intl.DateTimeFormat(locale === "cy" ? ["cy-GB", "en-GB"] : "en-GB", { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${stats.since}T00:00:00Z`)) })
            : c.notStarted}</li>
          {c.notes.map((n) => <li key={n}>{n}</li>)}
        </ul>
      </section>
    </div>
  );
}

function Bars({ rows, empty }: { rows: Row[]; empty: string }) {
  if (rows.length === 0) return <p className="mt-3 text-slate-600">{empty}</p>;
  const most = Math.max(...rows.map((r) => r.total));
  return (
    <ul className="mt-3 space-y-3">
      {rows.map((r) => (
        <li key={r.key}>
          <span className="flex justify-between gap-4 text-sm">
            <span className="min-w-0 break-words font-semibold text-slate-800">
              {r.to ? <Link href={r.to} className="text-teal-700 underline">{r.name}</Link> : r.name}
            </span>
            <span className="font-bold tabular-nums text-sea-900">{number(r.total)}</span>
          </span>
          <span className="block text-xs text-slate-600">{r.note}</span>
          <span aria-hidden="true" className="mt-1 block h-2 rounded-r bg-teal-600" style={{ width: `${Math.max((r.total / most) * 100, 1)}%` }} />
        </li>
      ))}
    </ul>
  );
}

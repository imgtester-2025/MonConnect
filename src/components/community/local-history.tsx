"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { PhotoFigure } from "@/components/content-photo";
import { formatDay, localName, type Named } from "@/components/marketplace/shared";
import { communityPhoto } from "@/lib/content-photos";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { usePageMeta } from "@/components/use-page-meta";
import { getSupabase } from "@/lib/supabase/client";

type Props = { locale: Locale; t: Dictionary };
type Area = Named & { slug: string };

interface Entry {
  id: string;
  when_en: string;
  when_cy: string;
  title_en: string;
  title_cy: string;
  body_en: string;
  body_cy: string;
  source_name: string;
  source_url: string;
  checked_at: string;
}
interface HistoryLink extends Named {
  id: string;
  about_en: string;
  about_cy: string;
  url: string;
  url_cy: string | null;
}

const card = "rounded-xl bg-white p-5 shadow-sm";
const link = "text-teal-700 underline";
const button = "inline-flex min-h-11 items-center rounded-full bg-teal-700 px-4 py-2 font-bold text-white hover:bg-sea-900";
const LINK_COLUMNS = "id, name_en, name_cy, about_en, about_cy, url, url_cy";
const historyHref = (locale: Locale, slug: string) => `${href(locale, "community-history")}?slug=${slug}`;

/** The way in from the Communities list. */
export function LocalHistoryCard({ locale, t }: Props) {
  const h = t.history;
  return (
    <aside className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-l-8 border-sun-300 bg-white p-5 shadow-sm">
      <div>
        <h2 className="text-2xl text-sea-900">{h.title}</h2>
        <p className="text-slate-700">{h.cardBody}</p>
      </div>
      <Link href={href(locale, "local-history")} className={button}>{h.open}</Link>
    </aside>
  );
}

/** A taste of the area's history on its community page. Shows nothing when there is none. */
export function HistoryTeaser({ slug, name, locale, t }: Props & { slug: string; name: string }) {
  const supabase = getSupabase();
  const [entries, setEntries] = useState<Pick<Entry, "id" | "when_en" | "when_cy" | "title_en" | "title_cy">[]>([]);
  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void supabase.from("history_entries").select("id, when_en, when_cy, title_en, title_cy, community:communities!inner(slug)")
      .eq("active", true).eq("community.slug", slug).order("sort_order")
      .then(({ data }) => active && setEntries((data ?? []) as unknown as Entry[]));
    return () => {
      active = false;
    };
  }, [supabase, slug]);
  if (!entries.length) return null;
  return (
    <section className={`${card} border-l-8 border-sun-300`} aria-labelledby="history">
      <h2 id="history" className="text-xl font-bold text-sea-900">{t.history.title}</h2>
      <ul className="mt-2 grid gap-x-6 gap-y-2 sm:grid-cols-2">
        {entries.map((e) => (
          <li key={e.id}><span className="text-sm text-slate-600">{e[`when_${locale}`]}</span><br /><span className="font-semibold">{e[`title_${locale}`]}</span></li>
        ))}
      </ul>
      <Link href={historyHref(locale, slug)} className={`mt-4 ${button}`}>{format(t.history.teaserMore, { name })}</Link>
    </section>
  );
}

function LinkList({ links, locale }: { links: HistoryLink[]; locale: Locale }) {
  return (
    <ul className="mt-3 grid gap-x-8 gap-y-4 sm:grid-cols-2">
      {links.map((l) => (
        <li key={l.id}>
          <a className={`font-semibold ${link}`} href={(locale === "cy" && l.url_cy) || l.url} target="_blank" rel="noopener noreferrer">{localName(l, locale)}</a>
          <p className="text-sm text-slate-700">{l[`about_${locale}`]}</p>
        </li>
      ))}
    </ul>
  );
}

function TellUs({ locale, t }: Props) {
  return <p className="text-sm text-slate-700">{t.history.about} <Link className={link} href={href(locale, "help")}>{t.history.tell}</Link></p>;
}

/** Every community, and the resources that cover the whole island. */
export function LocalHistory({ locale, t }: Props) {
  const supabase = getSupabase();
  const h = t.history;
  const [data, setData] = useState<{ areas: Area[]; links: HistoryLink[] } | null | "failed">(supabase ? null : "failed");
  useEffect(() => {
    if (!supabase) return;
    void (async () => {
      const [areas, links] = await Promise.all([
        supabase.from("communities").select("slug, name_en, name_cy").eq("active", true),
        supabase.from("history_links").select(LINK_COLUMNS).eq("active", true).is("community_id", null).order("sort_order"),
      ]);
      setData(areas.error || links.error ? "failed" : { areas: areas.data as Area[], links: links.data as HistoryLink[] });
    })();
  }, [supabase]);

  if (data === null) return <p className="text-slate-600">{h.loading}</p>;
  if (data === "failed") return <p role="alert" className={card}>{h.unavailable}</p>;
  const areas = [...data.areas].sort((a, b) => localName(a, locale).localeCompare(localName(b, locale), locale));
  return (
    <div className="space-y-8">
      <section aria-labelledby="areas" className={card}>
        <h2 id="areas" className="text-2xl text-sea-900">{h.chooseTitle}</h2>
        <p className="mt-1 text-slate-700">{h.chooseIntro}</p>
        <ul className="mt-3 gap-x-6 sm:columns-2 lg:columns-3">
          {areas.map((a) => (
            <li key={a.slug} className="break-inside-avoid"><Link className={`inline-block py-2 font-semibold ${link}`} href={historyHref(locale, a.slug)}>{localName(a, locale)}</Link></li>
          ))}
        </ul>
      </section>
      {data.links.length > 0 && (
        <section aria-labelledby="island" className={card}>
          <h2 id="island" className="text-2xl text-sea-900">{h.islandTitle}</h2>
          <p className="mt-1 text-slate-700">{h.islandIntro}</p>
          <LinkList links={data.links} locale={locale} />
        </section>
      )}
      <TellUs locale={locale} t={t} />
      <Link href={href(locale, "communities")} className={`inline-block font-semibold ${link}`}>← {t.community.back}</Link>
    </div>
  );
}

/** One community's history, chosen by ?slug=. */
export function CommunityHistory({ locale, t }: Props) {
  const supabase = getSupabase();
  const slug = useSearchParams().get("slug") ?? "";
  const h = t.history;
  const [data, setData] = useState<{ area: Area; entries: Entry[]; links: HistoryLink[] } | null | "failed" | "missing">(null);
  useEffect(() => {
    if (!supabase || !slug) return;
    let active = true;
    void supabase.from("communities")
      .select(`slug, name_en, name_cy, entries:history_entries(id, when_en, when_cy, title_en, title_cy, body_en, body_cy, source_name, source_url, checked_at), links:history_links(${LINK_COLUMNS})`)
      .eq("slug", slug).eq("active", true).eq("entries.active", true).eq("links.active", true)
      .order("sort_order", { referencedTable: "entries" }).order("sort_order", { referencedTable: "links" })
      .maybeSingle()
      .then(({ data: row, error }) => {
        if (!active) return;
        if (error) return setData("failed");
        if (!row) return setData("missing");
        const { entries, links, ...area } = row as unknown as Area & { entries: Entry[]; links: HistoryLink[] };
        setData({ area, entries, links });
      });
    return () => {
      active = false;
    };
  }, [supabase, slug]);

  const area = data && typeof data === "object" ? data.area : null;
  usePageMeta({ locale, path: "community-history", param: "slug", value: slug, title: area ? format(h.areaTitle, { name: localName(area, locale) }) : data === "missing" || !slug ? null : undefined, description: h.areaDescription });

  const back = <Link href={href(locale, "local-history")} className={`text-sm font-semibold ${link}`}>← {h.allHistory}</Link>;
  if (!supabase || data === "failed") return <p role="alert" className={card}>{h.unavailable}</p>;
  if (!slug || data === "missing") return <div className={card}><p className="mb-3">{h.notFound}</p>{back}</div>;
  if (data === null) return <p className="text-slate-600">{h.loading}</p>;

  const name = localName(data.area, locale);
  const photo = communityPhoto(slug);
  return (
    <article className="space-y-6">
      {back}
      <h1 className="text-4xl text-sea-900 sm:text-5xl">{format(h.areaTitle, { name })}</h1>
      {photo && <PhotoFigure photo={photo} alt={name} t={t} />}
      {data.entries.length === 0 ? <p className={card}>{h.none}</p> : (
        <ol className="space-y-4">
          {data.entries.map((e) => (
            <li key={e.id} className={`${card} sm:grid sm:grid-cols-[10rem_1fr] sm:gap-6`} data-history-entry>
              <p className="font-display text-xl font-semibold text-teal-700">{e[`when_${locale}`]}</p>
              <div>
                <h2 className="text-xl font-bold text-sea-900">{e[`title_${locale}`]}</h2>
                <p className="mt-1 max-w-prose text-slate-800">{e[`body_${locale}`]}</p>
                <p className="mt-2 text-xs text-slate-500">
                  <a className="underline" href={e.source_url} target="_blank" rel="noopener noreferrer">{format(h.source, { source: e.source_name, date: formatDay(e.checked_at, locale) })}</a>
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
      {data.links.length > 0 && (
        <section aria-labelledby="links" className={card}>
          <h2 id="links" className="text-2xl text-sea-900">{h.linksTitle}</h2>
          <LinkList links={data.links} locale={locale} />
        </section>
      )}
      <aside className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-l-8 border-sun-300 bg-white p-5 shadow-sm">
        <div>
          <h2 className="text-xl text-sea-900">{h.islandTitle}</h2>
          <p className="text-slate-700">{h.islandIntro}</p>
        </div>
        <Link href={`${href(locale, "local-history")}#island`} className={button}>{h.open}</Link>
      </aside>
      <TellUs locale={locale} t={t} />
      <Link href={`${href(locale, "community")}?slug=${slug}`} className={`inline-block font-semibold ${link}`}>{format(h.toCommunity, { name })}</Link>
    </article>
  );
}

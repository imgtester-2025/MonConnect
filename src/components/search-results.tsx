"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { buttonPrimary, buttonSecondary } from "@/components/admin/ui";
import { inputClass, Notice } from "@/components/auth/field";
import { businessHref } from "@/components/business/shared";
import { JobRow } from "@/components/jobs/board";
import { DemoBadge, listingHref, localName, Price } from "@/components/marketplace/shared";
import { useSiteState } from "@/components/site-state";
import { eventHref, formatEventWhen, pick, pickLang } from "@/lib/events";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { marketState, pageOpen } from "@/lib/marketplace/open";
import { ISLANDER_SLUG } from "@/lib/magazine";
import { placeName } from "@/lib/places";
import { href } from "@/lib/routes";
import {
  hasMore, matchingPages, minSearch, searchSections, sectionNav, withMore,
  type BusinessHit, type EventHit, type ListingHit, type PlaceHit, type SearchAnswer, type SearchGroup, type SearchSection, type TownHit,
} from "@/lib/search";
import { getSupabase } from "@/lib/supabase/client";

const morePageSize = 20;
const linkClass = "font-semibold text-teal-700 underline";

type Text = { locale: Locale; t: Dictionary };
type State = { kind: "loading" } | { kind: "error" } | { kind: "done"; answer: SearchAnswer };

/** One result: a link with a line about it. */
function Hit({ to, title, lang, demo, t, children }: { to: string; title: string; lang?: Locale; demo?: boolean; t: Dictionary; children?: ReactNode }) {
  return (
    <li>
      <Link href={to} className="block px-4 py-3 [overflow-wrap:anywhere] hover:bg-sea-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-600">
        <span className="font-semibold text-sea-900" lang={lang}>{title}</span>
        {demo && <> <DemoBadge t={t} /></>}
        {children && <span className="block text-sm text-slate-700">{children}</span>}
      </Link>
    </li>
  );
}

const joined = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(" · ");

function TownRow({ hit, locale, t }: { hit: TownHit } & Text) {
  const name = localName(hit, locale);
  const other = locale === "cy" ? hit.name_en : hit.name_cy;
  const community = localName(hit.community, locale);
  return (
    <Hit t={t} to={`${href(locale, "community")}?slug=${encodeURIComponent(hit.slug)}`} title={name}>
      {(other !== name || community !== name) && (
        <>
          {other !== name && <span lang={locale === "cy" ? "en" : "cy"}>{other}</span>}
          {other !== name && community !== name && " · "}
          {community !== name && format(t.search.community, { community })}
        </>
      )}
    </Hit>
  );
}

function PlaceRow({ hit, locale, t }: { hit: PlaceHit } & Text) {
  return (
    <Hit t={t} to={`${href(locale, "place")}?id=${hit.id}`} title={placeName(hit, locale)} demo={hit.origin === "demo"}>
      {joined(t.places.type[hit.type], hit.address || localName(hit.community, locale))}
    </Hit>
  );
}

function EventHitRow({ hit, locale, t }: { hit: EventHit } & Text) {
  const lang = pickLang(hit, locale);
  return (
    <Hit t={t} to={eventHref(href(locale, "event"), hit.id)} title={pick(hit, "title", locale)} lang={lang !== locale ? lang : undefined} demo={hit.origin === "demo"}>
      {hit.status !== "scheduled" && <strong className="text-alert-700">{t.news.statuses[hit.status]} · </strong>}
      {joined(formatEventWhen(hit.occ_start, hit.occ_end, hit.all_day, locale), hit.venue_name || localName(hit.community, locale))}
    </Hit>
  );
}

function BusinessRow({ hit, locale, t }: { hit: BusinessHit } & Text) {
  return (
    <Hit t={t} to={businessHref(locale, hit.slug)} title={hit.name} demo={hit.origin === "demo"}>
      {joined(localName(hit.category, locale), localName(hit.locality, locale)) || hit.summary}
    </Hit>
  );
}

function ListingRow({ hit, locale, t }: { hit: ListingHit } & Text) {
  return (
    <Hit t={t} to={listingHref(locale, hit.id)} title={hit.title} demo={hit.origin === "demo"}>
      <Price t={t} locale={locale} kind={hit.kind} pence={hit.price_pence} type={hit.price_type} />
      {` · ${joined(localName(hit.locality, locale), hit.status === "reserved" && t.market.statuses.reserved)}`}
    </Hit>
  );
}

function rows(section: SearchSection, a: SearchAnswer, text: Text): ReactNode {
  switch (section) {
    case "towns": return a.towns?.rows.map((h) => <TownRow key={`${h.slug}-${h.name_en}`} hit={h} {...text} />);
    case "eat_drink":
    case "visit":
    case "sport": return a[section]?.rows.map((h) => <PlaceRow key={h.id} hit={h} {...text} />);
    case "events": return a.events?.rows.map((h) => <EventHitRow key={h.id} hit={h} {...text} />);
    case "businesses": return a.businesses?.rows.map((h) => <BusinessRow key={h.slug} hit={h} {...text} />);
    case "freebay":
    case "for_sale": return a[section]?.rows.map((h) => <ListingRow key={h.id} hit={h} {...text} />);
    case "jobs": return a.jobs?.rows.map((h) => <JobRow key={h.id} job={h} {...text} />);
  }
}

function SearchForm({ query, locale, t }: { query: string } & Text) {
  const router = useRouter();
  const [typed, setTyped] = useState(query);
  return (
    <form role="search" className="mt-4 flex items-end gap-2" onSubmit={(e) => {
      e.preventDefault();
      router.push(`${href(locale, "search")}?q=${encodeURIComponent(typed.trim())}`);
    }}>
      <label className="min-w-0 flex-1 text-sm font-medium text-slate-800">
        {t.search.placeholder}
        <input type="search" name="q" value={typed} maxLength={100} onChange={(e) => setTyped(e.target.value)} className={inputClass} />
      </label>
      <button type="submit" className={`${buttonPrimary} sm:py-2.5`}>{t.search.submit}</button>
    </form>
  );
}

export function SearchResults({ locale, t }: Text) {
  const { markets } = useSiteState();
  const query = (useSearchParams()?.get("q") ?? "").trim().slice(0, 100);
  return (
    <>
      <SearchForm key={`form-${query}`} query={query} locale={locale} t={t} />
      {query ? <Results key={query} query={query} locale={locale} t={t} /> : <p className="mt-4 text-slate-700">{t.market.site[marketState(markets)].search}</p>}
    </>
  );
}

/** Mounted afresh for each search, so an earlier search's answers can't appear under a later one. */
function Results({ query, locale, t }: { query: string } & Text) {
  const supabase = getSupabase();
  const s = t.search;
  const { markets, islander } = useSiteState();
  const tooShort = query.length < minSearch;
  const [state, setState] = useState<State>({ kind: "loading" });
  const [busy, setBusy] = useState<SearchSection | null>(null);
  const [moreFailed, setMoreFailed] = useState<SearchSection | null>(null);
  const current = useRef(false);

  useEffect(() => {
    if (!supabase || tooShort) return;
    current.current = true;
    void supabase.rpc("site_search", { p_query: query }).then(({ data, error }) => {
      if (current.current) setState(error || !data ? { kind: "error" } : { kind: "done", answer: data as SearchAnswer });
    });
    return () => {
      current.current = false;
    };
  }, [supabase, query, tooShort]);

  if (tooShort) return <p className="mt-4 text-slate-700">{s.tooShort}</p>;

  async function more(section: SearchSection, group: SearchGroup<unknown>) {
    setBusy(section);
    setMoreFailed(null);
    const { data, error } = await supabase!.rpc("site_search", { p_query: query, p_section: section, p_limit: morePageSize, p_offset: group.rows.length });
    if (!current.current) return;
    setBusy(null);
    if (error || !data) return setMoreFailed(section);
    const next = (data as SearchAnswer)[section] as SearchGroup<unknown> | undefined;
    setState((was) => (was.kind === "done" ? { kind: "done", answer: { ...was.answer, [section]: withMore(group, next) } } : was));
  }

  const name = (section: SearchSection) => (section === "towns" ? s.towns : t.nav[sectionNav[section]]);
  const count = (group: SearchGroup<unknown>) => (group.total === null ? "" : ` (${group.total})`);
  const answer = state.kind === "done" ? state.answer : null;
  const groups = answer ? searchSections.flatMap((section) => (answer[section]?.rows.length && (section === "freebay" || section === "for_sale" ? markets[section] : true) ? [{ section, group: answer[section] as SearchGroup<unknown> }] : [])) : [];
  const pages = matchingPages(query, t).filter((p) => pageOpen(p.slug, markets) && (p.slug !== ISLANDER_SLUG || islander));

  return (
    <div className="mt-6 space-y-6">
      <p className="text-xl font-semibold text-sea-900 [overflow-wrap:anywhere]">{format(s.resultsFor, { query })}</p>
      {pages.length > 0 && (
        <section aria-labelledby="search-pages">
          <h2 id="search-pages" className="font-semibold text-slate-800">{s.pages}</h2>
          <ul className="mt-2 flex flex-wrap gap-2">
            {pages.map((p) => (
              <li key={p.slug}>
                <Link href={href(locale, p.slug)} className="inline-block rounded-full bg-sun-300 px-4 py-2 font-semibold text-sea-900 hover:bg-sun-400">{p.name}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div aria-live="polite">
        {!supabase ? <Notice tone="info">{t.status.notConnected}</Notice>
          : state.kind === "loading" ? <p className="text-slate-600">{s.searching}</p>
          : state.kind === "error" ? <Notice tone="error">{s.failed}</Notice>
          : groups.length === 0 ? pages.length === 0 && (
            <div className="space-y-2 text-slate-700">
              <p className="[overflow-wrap:anywhere]">{format(s.nothing, { query })}</p>
              {answer?.suggestions?.length ? (
                <>
                  <p>{s.didYouMean}</p>
                  <ul className="flex flex-wrap gap-x-4 gap-y-2">
                    {answer.suggestions.map((x) => (
                      <li key={x}><Link href={`${href(locale, "search")}?q=${encodeURIComponent(x)}`} className={linkClass}>{x}</Link></li>
                    ))}
                  </ul>
                </>
              ) : <p>{s.nothingHint}</p>}
            </div>
          ) : groups.length > 1 && (
            <nav aria-label={s.jumpTo} className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
              {groups.map(({ section, group }) => <a key={section} href={`#search-${section}`} className={linkClass}>{name(section)}{count(group)}</a>)}
            </nav>
          )}
      </div>
      {answer && groups.map(({ section, group }) => (
        <section key={section} id={`search-${section}`} data-search-section={section} aria-labelledby={`search-title-${section}`} className="scroll-mt-4">
          <h2 id={`search-title-${section}`} className="text-lg font-bold text-sea-900">
            {name(section)}{group.total !== null && <span className="font-normal text-slate-600">{count(group)}</span>}
          </h2>
          <ul className={section === "jobs" ? "mt-2 space-y-3" : "mt-2 divide-y divide-sea-100 overflow-hidden rounded-lg bg-white shadow-sm ring-1 ring-slate-200"}>
            {rows(section, answer, { locale, t })}
          </ul>
          {moreFailed === section && <div className="mt-2"><Notice tone="error">{s.failed}</Notice></div>}
          {hasMore(group) && (
            <button type="button" className={`${buttonSecondary} mt-2`} disabled={busy !== null} aria-label={format(s.showMoreOf, { section: name(section) })}
              onClick={() => void more(section, group)}>
              {busy === section ? s.searching : s.showMore}
            </button>
          )}
        </section>
      ))}
    </div>
  );
}

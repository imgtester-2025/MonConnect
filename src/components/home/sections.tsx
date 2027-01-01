import { MarketText, PageOpenOnly } from "@/components/marketplace/market-open";
import { PuffinCardOnly } from "@/components/site-state";
import Link from "next/link";
import { PhotoImage } from "@/components/content-photo";
import { Credits, Heading, zoom } from "@/components/home/parts";
import { homeCommunities, islandNumbers, nameStories } from "@/lib/home";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { photos, photoSrc } from "@/lib/photos";
import { href, moduleRoutes } from "@/lib/routes";

type Props = { locale: Locale; t: Dictionary };
type Slug = (typeof moduleRoutes)[number]["slug"];

const route = (slug: Slug) => moduleRoutes.find((m) => m.slug === slug)!;
const shade = "absolute inset-0 bg-gradient-to-t from-sea-950/85 via-sea-950/20 to-transparent";

/** The five things people come for first, with Places to Visit given the most room. */
export function OutAndAbout({ locale, t }: Props) {
  const tiles = [
    { ...route("places"), span: "sm:col-span-2 lg:row-span-2", big: true },
    { ...route("eat-drink"), span: "", big: false },
    { ...route("whats-on"), span: "", big: false },
    { ...route("sport-leisure"), span: "", big: false },
    { ...route("travel"), span: "", big: false },
  ];
  return (
    <section aria-labelledby="out-heading">
      <Heading id="out-heading" title={t.home.outTitle} body={t.home.outBody} />
      <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:auto-rows-[15rem] lg:grid-cols-4">
        {tiles.map((m) => (
          <li key={m.slug} className={m.span}>
            <Link href={href(locale, m.slug)} className={`group relative flex h-full ${m.big ? "min-h-80" : "min-h-56"} flex-col justify-end overflow-hidden rounded-2xl`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- static export: pre-sized files */}
              <img src={photoSrc(m.photo, 960)} alt="" loading="lazy" decoding="async"
                className={`absolute inset-0 h-full w-full object-cover ${zoom}`} style={{ objectPosition: photos[m.photo].position }} />
              <span aria-hidden="true" className={shade} />
              <span className="relative p-5 text-white">
                <span className={`block font-display font-semibold leading-tight ${m.big ? "text-4xl sm:text-5xl" : "text-2xl"}`}>{t.modules[m.key].title}</span>
                <span className={`mt-1 block max-w-md ${m.big ? "text-lg" : "text-sm"}`}>{t.modules[m.key].body}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <Credits t={t} list={tiles.map((m) => photos[m.photo])} />
    </section>
  );
}

// Beach huts, painted in turn so neighbours never match: roof, walls.
const huts: { slug: Slug; roof: string; wall: string }[] = [
  { slug: "freebay", roof: "var(--color-sea-800)", wall: "bg-sun-400" },
  { slug: "for-sale", roof: "var(--color-sea-900)", wall: "bg-coral-500" },
  { slug: "businesses", roof: "var(--color-teal-700)", wall: "bg-mint-300" },
  { slug: "jobs", roof: "var(--color-sea-900)", wall: "bg-sea-100" },
  { slug: "communities", roof: "var(--color-sea-800)", wall: "bg-sun-300" },
  { slug: "updates", roof: "var(--color-coral-500)", wall: "bg-mint-300" },
];

/** The everyday side of the island, as a row of beach huts. */
export function IslandLife({ locale, t }: Props) {
  return (
    <section aria-labelledby="life-heading">
      <Heading id="life-heading" title={t.home.lifeTitle} body={<MarketText t={t} text="life" />} />
      <ul className="mt-6 grid grid-cols-2 gap-x-3 gap-y-5 border-b-8 border-sand-200 sm:grid-cols-3 lg:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
        {huts.map(({ slug, roof, wall }) => {
          const m = route(slug);
          return (
            <PageOpenOnly key={slug} slug={slug}>
              <li>
                <Link href={href(locale, slug)} className="group flex h-full flex-col transition hover:-translate-y-1">
                  <svg aria-hidden="true" viewBox="0 0 200 56" preserveAspectRatio="none" className="block h-12 w-full sm:h-14">
                    <path d="M100 0l100 44v12H0V44z" fill={roof} />
                  </svg>
                  <span className={`mx-2 block grow px-4 pb-6 pt-4 text-sea-950 ${wall}`}>
                    <span className="block font-display text-xl font-semibold leading-tight group-hover:underline">{t.modules[m.key].title}</span>
                    <span className="mt-2 block text-sm">{t.modules[m.key].body}</span>
                  </span>
                </Link>
              </li>
            </PageOpenOnly>
          );
        })}
      </ul>
    </section>
  );
}

/** Straight to a community page, by name and view. */
export function FindYourPatch({ locale, t }: Props) {
  const list = homeCommunities.filter((c) => c.photo);
  return (
    <section aria-labelledby="patch-heading">
      <Heading id="patch-heading" title={t.home.communitiesTitle} body={t.home.communitiesBody} link={{ href: href(locale, "communities"), label: t.home.communitiesAll }} />
      <ul className="mt-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {list.map((c) => (
          <li key={c.slug}>
            <Link href={`${href(locale, "community")}?slug=${c.slug}`} className="group relative block aspect-[4/3] overflow-hidden rounded-2xl bg-sea-100">
              <PhotoImage photo={c.photo!} alt="" sizes="(min-width: 1024px) 17rem, 50vw" className={`object-cover ${zoom}`} />
              <span aria-hidden="true" className={shade} />
              <span className="absolute inset-x-0 bottom-0 p-3 font-display text-xl font-semibold leading-tight text-white sm:p-4">{c.name[locale]}</span>
            </Link>
          </li>
        ))}
      </ul>
      <Credits t={t} list={list.map((c) => c.photo!)} />
    </section>
  );
}

/** Welsh and English names, and the stories behind them. */
export function NameStories({ locale, t }: Props) {
  const n = t.explore.names;
  return (
    <section aria-labelledby="names-heading">
      <h2 id="names-heading" className="text-4xl text-white sm:text-5xl">{n.title}</h2>
      <p className="mt-2 max-w-xl text-lg text-sea-100">{n.body}</p>
      <ul className="mt-8 grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
        {nameStories.map((s) => {
          const item = n.items[s.key];
          return (
            <li key={s.key} className="border-t-4 border-sun-400 pt-4">
              <h3 className="text-2xl text-sun-300" lang="cy">{item.name}</h3>
              <p className="font-semibold text-white">{item.other}</p>
              <p className="mt-2 text-sea-50">{item.story}</p>
              <p className="mt-3 text-sm text-sea-100">
                {s.path && <><Link className="font-semibold underline" href={`${href(locale)}${s.path}`}>{format(n.see, { place: item.name })}</Link>{" · "}</>}
                <a className="underline" href={s.source.url} target="_blank" rel="noopener noreferrer">{format(n.source, { source: s.source.name })}</a>
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Shortcuts for people who live here and people visiting, with the numbers worth keeping. */
export function HandyToKnow({ locale, t }: Props) {
  const h = t.explore.handy;
  const lists = [
    { title: h.live, edge: "border-coral-500", links: [["localHelp", "local-help"], ["community", "communities"], ["jobs", "jobs"], ["business", "businesses"], ["free", "freebay"], ["sell", "for-sale"], ["news", "updates"]] },
    { title: h.visiting, edge: "border-mint-300", links: [["map", "places/?view=map"], ["beaches", "places/?type=beach"], ["food", "eat-drink"], ["sport", "sport-leisure"], ["travel", "travel"], ["card", "puffin-card"]] },
  ] as const;
  const card = "rounded-2xl border-t-8 bg-white p-6 shadow-sm";
  return (
    <section aria-labelledby="handy-heading">
      <h2 id="handy-heading" className="text-4xl text-sea-900 sm:text-5xl">{h.title}</h2>
      <div className="mt-6 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {lists.map((l) => (
          <div key={l.title} className={`${card} ${l.edge}`}>
            <h3 className="text-2xl text-sea-900">{l.title}</h3>
            <ul className="mt-2 divide-y divide-slate-100">
              {l.links.map(([key, path]) => {
                const item = (label: string) => (
                  <li key={key}>
                    <Link href={path.includes("?") ? `${href(locale)}${path}` : href(locale, path)} className="block py-2.5 font-semibold text-teal-700 hover:underline">{label}</Link>
                  </li>
                );
                return key === "card" ? <PuffinCardOnly key={key} soon={item(t.pass.soon.link)}>{item(h.links[key])}</PuffinCardOnly> : <PageOpenOnly key={key} slug={path}>{item(h.links[key])}</PageOpenOnly>;
              })}
            </ul>
          </div>
        ))}
        <div className={`${card} border-sun-400 md:col-span-2 lg:col-span-1`}>
          <h3 className="text-2xl text-sea-900">{h.numbersTitle}</h3>
          <ul className="mt-2 divide-y divide-slate-100">
            {islandNumbers.map((x) => (
              <li key={x.key} className="flex items-baseline gap-3 py-2">
                <a href={`tel:${x.number.replace(/ /g, "")}`} className="shrink-0 font-display text-xl font-semibold text-teal-700 underline">{x.number}</a>
                <span className="text-sm text-slate-700">{h.numbers[x.key]}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

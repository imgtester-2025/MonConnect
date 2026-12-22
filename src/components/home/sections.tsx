import Link from "next/link";
import { PhotoImage } from "@/components/content-photo";
import { contentPhoto, type ContentPhoto } from "@/lib/content-photos";
import { dayOutIdeas, homeCommunities } from "@/lib/home";
import type { Dictionary, Locale } from "@/lib/i18n";
import { photos, photoSrc } from "@/lib/photos";
import { href, moduleRoutes } from "@/lib/routes";

type Props = { locale: Locale; t: Dictionary };
type Slug = (typeof moduleRoutes)[number]["slug"];

const route = (slug: Slug) => moduleRoutes.find((m) => m.slug === slug)!;
const shade = "absolute inset-0 bg-gradient-to-t from-sea-950/85 via-sea-950/20 to-transparent";
const zoom = "transition duration-500 group-hover:scale-105";

function Heading({ id, title, body, link }: { id: string; title: string; body: string; link?: { href: string; label: string } }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
      <div>
        <h2 id={id} className="text-4xl text-sea-900 sm:text-5xl">{title}</h2>
        <p className="mt-2 max-w-xl text-lg text-slate-700">{body}</p>
      </div>
      {link && <Link href={link.href} className="font-bold text-teal-700 underline decoration-2 underline-offset-4 hover:text-sea-900">{link.label}</Link>}
    </div>
  );
}

/** Every photo in a section, credited together underneath it. */
function Credits({ list, t }: { list: Pick<ContentPhoto, "author" | "license" | "licenseUrl" | "sourceUrl">[]; t: Dictionary }) {
  return (
    <p className="mt-3 text-xs text-slate-600">
      {t.home.photoCredits}:{" "}
      {list.map((p, i) => (
        <span key={p.sourceUrl}>
          {i > 0 && ", "}
          <a className="underline" href={p.sourceUrl} target="_blank" rel="noopener noreferrer">{p.author}</a>{" "}
          (<a className="underline" href={p.licenseUrl} target="_blank" rel="license noopener noreferrer">{p.license}</a>)
        </span>
      ))}
    </p>
  );
}

/** The four things people come for first, with Places to Visit given the most room. */
export function OutAndAbout({ locale, t }: Props) {
  const tiles = [
    { ...route("places"), span: "sm:col-span-2 lg:row-span-2", big: true },
    { ...route("eat-drink"), span: "", big: false },
    { ...route("whats-on"), span: "", big: false },
    { ...route("travel"), span: "sm:col-span-2", big: false },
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

/** Postcards that open Places to Visit already filtered to one kind of place. */
export function DayOutIdeas({ locale, t }: Props) {
  const cards = dayOutIdeas.map((c) => ({ ...c, photo: contentPhoto(c.photo).photo }));
  return (
    <section aria-labelledby="ideas-heading">
      <Heading id="ideas-heading" title={t.home.ideasTitle} body={t.home.ideasBody} link={{ href: href(locale, "places"), label: t.home.ideasAll }} />
      <ul className="-mx-4 mt-6 flex snap-x scroll-px-4 gap-4 overflow-x-auto px-4 pb-3 lg:mx-0 lg:grid lg:grid-cols-4 lg:overflow-visible lg:px-0">
        {cards.map((c) => (
          <li key={c.type} className="w-60 shrink-0 snap-start lg:w-auto">
            <Link href={`${href(locale, "places")}?type=${c.type}`} className="group block rounded-lg bg-white p-3 shadow-md transition hover:-translate-y-1 hover:shadow-xl">
              <span className="block aspect-[4/5] overflow-hidden rounded-md bg-sea-100">
                <PhotoImage photo={c.photo} alt="" sizes="(min-width: 1024px) 17rem, 15rem" className={`object-cover ${zoom}`} />
              </span>
              <span className="block px-1 pb-1 pt-3 font-display text-xl font-semibold leading-tight text-sea-900">{t.places.types[c.type]}</span>
            </Link>
          </li>
        ))}
      </ul>
      <Credits t={t} list={cards.map((c) => c.photo)} />
    </section>
  );
}

// Beach huts, painted in turn so neighbours never match: roof, walls.
const huts: { slug: Slug; roof: string; wall: string }[] = [
  { slug: "freebay", roof: "var(--color-sea-800)", wall: "bg-sun-400" },
  { slug: "for-sale", roof: "var(--color-sea-900)", wall: "bg-coral-500" },
  { slug: "businesses", roof: "var(--color-teal-700)", wall: "bg-mint-300" },
  { slug: "communities", roof: "var(--color-sea-800)", wall: "bg-sun-300" },
  { slug: "updates", roof: "var(--color-coral-500)", wall: "bg-sea-100" },
];

/** The everyday side of the island, as a row of beach huts. */
export function IslandLife({ locale, t }: Props) {
  return (
    <section aria-labelledby="life-heading">
      <Heading id="life-heading" title={t.home.lifeTitle} body={t.home.lifeBody} />
      <ul className="mt-6 grid grid-cols-2 gap-x-3 gap-y-5 border-b-8 border-sand-200 sm:grid-cols-3 lg:grid-cols-5">
        {huts.map(({ slug, roof, wall }) => {
          const m = route(slug);
          return (
            <li key={slug} className="last:max-sm:col-span-2">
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

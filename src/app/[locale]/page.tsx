import { AdSlot } from "@/components/business/ad-slot";
import { LatestListings } from "@/components/marketplace/latest-listings";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PhotoBackground } from "@/components/photo-background";
import { getDictionary, isLocale } from "@/lib/i18n";
import { photos, photoSrc } from "@/lib/photos";
import { href, moduleRoutes } from "@/lib/routes";

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  const tiles = moduleRoutes.filter((m) => m.slug !== "help" && m.slug !== "advertise");

  return (
    <>
      <PhotoBackground photo="south-stack" locale={locale} priority className="min-h-[70vh]">
        <div className="mx-auto flex min-h-[70vh] max-w-6xl flex-col justify-center px-4 py-16">
          <h1 className="max-w-2xl text-4xl font-bold leading-tight text-white drop-shadow sm:text-6xl">{t.home.heroTitle}</h1>
          <p className="mt-5 max-w-xl text-lg text-sea-50 drop-shadow sm:text-xl">{t.home.heroBody}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href={href(locale, "register-interest")}
              className="rounded-md bg-white px-5 py-3 font-semibold text-sea-900 shadow hover:bg-sea-100"
            >
              {t.home.registerInterestCta}
            </Link>
            <Link
              href={href(locale, "travel")}
              className="rounded-md border border-white/70 bg-sea-950/30 px-5 py-3 font-semibold text-white backdrop-blur hover:bg-sea-950/50"
            >
              {t.nav.travel}
            </Link>
          </div>
        </div>
      </PhotoBackground>

      <div className="mx-auto max-w-6xl space-y-12 px-4 py-10">
        <section aria-labelledby="alerts-heading" className="rounded-xl border border-sea-100 bg-white p-6 shadow-sm">
          <h2 id="alerts-heading" className="text-xl font-bold text-sea-900">{t.home.alertsTitle}</h2>
          <p className="mt-1 text-sm font-semibold uppercase tracking-wide text-slate-500">{t.status.notConnected}</p>
          <p className="mt-2 text-slate-700">{t.home.alertsEmpty}</p>
        </section>

        <AdSlot placement="homepage" t={t} />

        <section aria-labelledby="explore-heading">
          <h2 id="explore-heading" className="text-2xl font-bold text-sea-900">{t.home.quickAccess}</h2>
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {tiles.map((m) => (
              <li key={m.slug}>
                <Link
                  href={href(locale, m.slug)}
                  className="group relative flex h-56 flex-col justify-end overflow-hidden rounded-xl shadow-sm transition hover:shadow-lg"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- static export: pre-sized files */}
                  <img
                    src={photoSrc(m.photo, 960)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-105"
                    style={{ objectPosition: photos[m.photo].position }}
                  />
                  <span aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-sea-950/90 via-sea-950/40 to-transparent" />
                  <span className="relative p-4">
                    <span className="block text-lg font-semibold text-white">{t.modules[m.key].title}</span>
                    <span className="mt-1 block text-sm text-sea-50">{t.modules[m.key].body}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          <section aria-labelledby="listings-heading" className="rounded-xl bg-white p-6 shadow-sm">
            <h2 id="listings-heading" className="text-xl font-bold text-sea-900">{t.home.latestListings}</h2>
            <LatestListings locale={locale} t={t} />
          </section>
          <section aria-labelledby="events-heading" className="rounded-xl bg-white p-6 shadow-sm">
            <h2 id="events-heading" className="text-xl font-bold text-sea-900">{t.home.featuredEvents}</h2>
            <p className="mt-2 text-slate-700">{t.home.featuredEventsEmpty}</p>
          </section>
        </div>
      </div>

      <PhotoBackground photo="benllech" locale={locale} className="mt-4">
        <div className="mx-auto max-w-6xl px-4 py-20">
          <h2 className="text-3xl font-bold text-white drop-shadow">{t.home.registerInterestTitle}</h2>
          <p className="mt-3 max-w-2xl text-lg text-sea-50 drop-shadow">{t.home.registerInterestBody}</p>
          <Link
            href={href(locale, "register-interest")}
            className="mt-6 inline-block rounded-md bg-white px-5 py-3 font-semibold text-sea-900 shadow hover:bg-sea-100"
          >
            {t.home.registerInterestCta}
          </Link>
        </div>
      </PhotoBackground>
    </>
  );
}

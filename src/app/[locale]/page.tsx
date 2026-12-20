import Link from "next/link";
import { notFound } from "next/navigation";
import { getDictionary, isLocale } from "@/lib/i18n";
import { href, moduleRoutes } from "@/lib/routes";

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  const tiles = moduleRoutes.filter((m) => m.slug !== "help" && m.slug !== "advertise");

  return (
    <>
      <section className="relative overflow-hidden bg-gradient-to-b from-sea-800 to-teal-700 text-white">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:py-20">
          <h1 className="max-w-2xl text-4xl font-bold leading-tight sm:text-5xl">{t.home.heroTitle}</h1>
          <p className="mt-4 max-w-2xl text-lg text-sea-100">{t.home.heroBody}</p>
          <Link
            href={href(locale, "register-interest")}
            className="mt-8 inline-block rounded-md bg-white px-5 py-3 font-semibold text-sea-900 hover:bg-sea-100"
          >
            {t.home.registerInterestCta}
          </Link>
        </div>
        <svg aria-hidden="true" className="block w-full text-sea-50" viewBox="0 0 1440 60" preserveAspectRatio="none">
          <path fill="currentColor" d="M0 40c240-40 480 40 720 20s480-40 720-10v10H0z" />
        </svg>
      </section>

      <div className="mx-auto max-w-6xl space-y-12 px-4 py-8">
        <section aria-labelledby="alerts-heading" className="rounded-lg border border-sea-100 bg-white p-6 shadow-sm">
          <h2 id="alerts-heading" className="text-xl font-bold text-sea-900">{t.home.alertsTitle}</h2>
          <p className="mt-1 text-sm font-semibold uppercase tracking-wide text-slate-500">{t.status.notConnected}</p>
          <p className="mt-2 text-slate-700">{t.home.alertsEmpty}</p>
        </section>

        <section aria-labelledby="explore-heading">
          <h2 id="explore-heading" className="text-2xl font-bold text-sea-900">{t.home.quickAccess}</h2>
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {tiles.map((m) => (
              <li key={m.slug}>
                <Link
                  href={href(locale, m.slug)}
                  className="block h-full rounded-lg border border-sea-100 bg-white p-5 shadow-sm transition hover:border-teal-600 hover:shadow"
                >
                  <span className="block text-lg font-semibold text-sea-900">{t.modules[m.key].title}</span>
                  <span className="mt-1 block text-sm text-slate-600">{t.modules[m.key].body}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          <section aria-labelledby="listings-heading" className="rounded-lg bg-white p-6 shadow-sm">
            <h2 id="listings-heading" className="text-xl font-bold text-sea-900">{t.home.latestListings}</h2>
            <p className="mt-2 text-slate-700">{t.home.latestListingsEmpty}</p>
          </section>
          <section aria-labelledby="events-heading" className="rounded-lg bg-white p-6 shadow-sm">
            <h2 id="events-heading" className="text-xl font-bold text-sea-900">{t.home.featuredEvents}</h2>
            <p className="mt-2 text-slate-700">{t.home.featuredEventsEmpty}</p>
          </section>
        </div>

        <section className="rounded-lg bg-sand-100 p-6">
          <h2 className="text-xl font-bold text-sea-900">{t.home.registerInterestTitle}</h2>
          <p className="mt-2 max-w-2xl text-slate-700">{t.home.registerInterestBody}</p>
          <Link href={href(locale, "register-interest")} className="mt-4 inline-block font-semibold text-teal-700 underline">
            {t.home.registerInterestCta}
          </Link>
        </section>
      </div>
    </>
  );
}

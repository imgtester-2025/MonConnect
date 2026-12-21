import { AdSlot } from "@/components/business/ad-slot";
import { LatestListings } from "@/components/marketplace/latest-listings";
import { HomeAlerts } from "@/components/news/updates";
import { HomeEvents } from "@/components/news/whats-on";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PhotoBackground } from "@/components/photo-background";
import { PassCard } from "@/components/pass/pass-card";
import { format, getDictionary, isLocale } from "@/lib/i18n";
import { photos, photoSrc } from "@/lib/photos";
import { href, moduleRoutes } from "@/lib/routes";

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  const tiles = moduleRoutes.filter((m) => m.slug !== "help" && m.slug !== "advertise");
  // Beach-hut colours, in turn, so neighbouring tiles never match.
  const huts = ["bg-sun-400 text-sea-900", "bg-coral-500 text-sea-950", "bg-mint-300 text-sea-950", "bg-sea-100 text-sea-900"];

  return (
    <>
      <PhotoBackground photo="south-stack" locale={locale} priority wave className="min-h-[70vh]">
        <div className="mx-auto flex min-h-[70vh] max-w-6xl flex-col justify-center px-4 pb-24 pt-16">
          <h1 className="max-w-3xl text-5xl font-semibold leading-[1.05] text-white drop-shadow-md sm:text-7xl">{t.home.heroTitle}</h1>
          <p className="mt-5 max-w-xl text-lg text-sea-50 drop-shadow sm:text-xl">{t.home.heroBody}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href={href(locale, "register-interest")}
              className="rounded-full bg-sun-400 px-6 py-3 text-lg font-bold text-sea-900 shadow-lg hover:bg-sun-300"
            >
              {t.home.registerInterestCta}
            </Link>
            <Link
              href={href(locale, "travel")}
              className="rounded-full border-2 border-white bg-sea-950/30 px-6 py-3 text-lg font-bold text-white backdrop-blur hover:bg-sea-950/50"
            >
              {t.nav.travel}
            </Link>
          </div>
        </div>
      </PhotoBackground>

      <div className="mx-auto max-w-6xl space-y-12 px-4 py-10">
        <section aria-labelledby="alerts-heading" className="rounded-2xl border-l-8 border-coral-500 bg-white p-6 shadow-sm">
          <h2 id="alerts-heading" className="text-2xl text-sea-900">{t.home.alertsTitle}</h2>
          <HomeAlerts locale={locale} t={t} />
        </section>

        <AdSlot placement="homepage" t={t} />

        <section aria-labelledby="explore-heading">
          <h2 id="explore-heading" className="text-3xl text-sea-900 sm:text-4xl">{t.home.quickAccess}</h2>
          <ul className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {tiles.map((m, i) => (
              <li key={m.slug}>
                <Link
                  href={href(locale, m.slug)}
                  className="group relative flex h-64 flex-col justify-end overflow-hidden rounded-2xl shadow-sm ring-4 ring-white transition hover:shadow-xl"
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
                  <span aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-sea-950/80 via-sea-950/10 to-transparent" />
                  <span className="relative p-3">
                    <span className={`inline-block rounded-full px-3 py-1 font-display text-lg font-semibold ${huts[i % huts.length]}`}>
                      {t.modules[m.key].title}
                    </span>
                    <span className="mt-2 block text-sm font-semibold text-white drop-shadow">{t.modules[m.key].body}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="pass-heading" className="grid items-center gap-8 overflow-hidden rounded-3xl bg-sun-400 p-6 shadow-sm sm:p-10 lg:grid-cols-[1fr_24rem]">
          <div>
            <h2 id="pass-heading" className="text-3xl text-sea-900 sm:text-4xl">{t.pass.home.title}</h2>
            <p className="mt-1 font-display text-xl font-semibold text-sea-900/80">{t.pass.otherName}</p>
            <p className="mt-3 max-w-xl text-lg text-sea-900">{t.pass.home.body}</p>
            <Link href={href(locale, "puffin-pass")} className="mt-5 inline-block rounded-full bg-sea-900 px-6 py-3 text-lg font-bold text-white shadow hover:bg-teal-700">
              {t.pass.home.cta}
            </Link>
          </div>
          <PassCard design="clifftop" name={t.pass.sampleName} detail={format(t.pass.validTo, { date: "…" })} chip={t.pass.sampleChip}
            label={format(t.pass.cardLabel, { design: locale === "cy" ? "Pen y clogwyn" : "Clifftop", name: t.pass.sampleName })}
            className="w-full rotate-[-4deg] drop-shadow-2xl" />
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          <section aria-labelledby="listings-heading" className="rounded-2xl border-t-8 border-sun-400 bg-white p-6 shadow-sm">
            <h2 id="listings-heading" className="text-2xl text-sea-900">{t.home.latestListings}</h2>
            <LatestListings locale={locale} t={t} />
          </section>
          <section aria-labelledby="events-heading" className="rounded-2xl border-t-8 border-mint-300 bg-white p-6 shadow-sm">
            <h2 id="events-heading" className="text-2xl text-sea-900">{t.home.featuredEvents}</h2>
            <HomeEvents locale={locale} t={t} />
          </section>
        </div>
      </div>

      <PhotoBackground photo="benllech" locale={locale} className="mt-4">
        <div className="mx-auto max-w-6xl px-4 py-20">
          <h2 className="text-4xl font-semibold text-white drop-shadow sm:text-5xl">{t.home.registerInterestTitle}</h2>
          <p className="mt-3 max-w-2xl text-lg text-sea-50 drop-shadow">{t.home.registerInterestBody}</p>
          <Link
            href={href(locale, "register-interest")}
            className="mt-6 inline-block rounded-full bg-sun-400 px-6 py-3 text-lg font-bold text-sea-900 shadow-lg hover:bg-sun-300"
          >
            {t.home.registerInterestCta}
          </Link>
        </div>
      </PhotoBackground>
    </>
  );
}

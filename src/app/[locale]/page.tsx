import { AdSlot } from "@/components/business/ad-slot";
import { HeroSlideshow } from "@/components/home/hero-slideshow";
import { DayOutIdeas, FindYourPatch, IslandLife, OutAndAbout } from "@/components/home/sections";
import { LatestListings } from "@/components/marketplace/latest-listings";
import { HomeAlerts } from "@/components/news/updates";
import { HomeEvents } from "@/components/news/whats-on";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PhotoBackground } from "@/components/photo-background";
import { Wave } from "@/components/wave";
import { PassCard } from "@/components/pass/pass-card";
import { format, getDictionary, isLocale } from "@/lib/i18n";
import { heroSlides } from "@/lib/home";
import { href } from "@/lib/routes";

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);

  return (
    <>
      <HeroSlideshow slides={heroSlides} locale={locale} t={t}>
        <h1 className="text-balance text-5xl leading-[1.02] text-white drop-shadow-md sm:text-7xl">{t.home.heroTitle}</h1>
        <p className="mt-4 max-w-2xl text-lg text-white drop-shadow sm:text-xl">{t.home.heroBody}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href={href(locale, "places")} className="rounded-full bg-sun-400 px-6 py-3 text-lg font-bold text-sea-900 shadow-lg hover:bg-sun-300">
            {t.nav.places}
          </Link>
          <Link href={href(locale, "whats-on")} className="rounded-full border-2 border-white bg-sea-950/40 px-6 py-3 text-lg font-bold text-white backdrop-blur hover:bg-sea-950/60">
            {t.nav.whatsOn}
          </Link>
        </div>
      </HeroSlideshow>

      <div className="mx-auto max-w-6xl space-y-14 px-4 pb-14 pt-6">
        <section aria-labelledby="alerts-heading" className="rounded-2xl border-l-8 border-coral-500 bg-white p-6 shadow-sm">
          <h2 id="alerts-heading" className="text-2xl text-sea-900">{t.home.alertsTitle}</h2>
          <HomeAlerts locale={locale} t={t} />
        </section>

        <OutAndAbout locale={locale} t={t} />

        <AdSlot placement="homepage" t={t} />
      </div>

      <Wave fill="var(--color-sand-100)" />
      <div className="bg-sand-100">
        <div className="mx-auto max-w-6xl px-4 py-12">
          <DayOutIdeas locale={locale} t={t} />
        </div>
      </div>
      <Wave fill="var(--color-sand-100)" flip />

      <div className="mx-auto max-w-6xl space-y-16 px-4 py-12">
        <IslandLife locale={locale} t={t} />

        <section aria-labelledby="pass-heading" className="grid items-center gap-8 overflow-hidden rounded-3xl bg-sun-400 p-6 shadow-sm sm:p-10 lg:grid-cols-[1fr_24rem]">
          <div>
            <h2 id="pass-heading" className="text-3xl text-sea-900 sm:text-4xl">{t.pass.home.title}</h2>
            <p className="mt-1 font-display text-xl font-semibold text-sea-900/80">{t.pass.otherName}</p>
            <p className="mt-3 max-w-xl text-lg text-sea-900">{t.pass.home.body}</p>
            <Link href={href(locale, "puffin-card")} className="mt-5 inline-block rounded-full bg-sea-900 px-6 py-3 text-lg font-bold text-white shadow hover:bg-teal-700">
              {t.pass.home.cta}
            </Link>
          </div>
          <PassCard design="clifftop" name={t.pass.sampleName} detail={format(t.pass.validTo, { date: "…" })} chip={t.pass.sampleChip}
            label={format(t.pass.cardLabel, { design: locale === "cy" ? "Pen y clogwyn" : "Clifftop", name: t.pass.sampleName })}
            className="w-full rotate-[-4deg] drop-shadow-2xl" />
        </section>

        <FindYourPatch locale={locale} t={t} />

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

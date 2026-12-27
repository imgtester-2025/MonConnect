import { AdSlot } from "@/components/business/ad-slot";
import { ExploreBand } from "@/components/explore/home-band";
import { HeroSlideshow } from "@/components/home/hero-slideshow";
import { DayOutIdeas } from "@/components/home/day-out-ideas";
import { Finder } from "@/components/home/finder";
import { TodayPanel } from "@/components/home/today";
import { FindYourPatch, HandyToKnow, IslandLife, NameStories, OutAndAbout } from "@/components/home/sections";
import { LatestListings } from "@/components/marketplace/latest-listings";
import { HomeEvents } from "@/components/news/whats-on";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PhotoBackground } from "@/components/photo-background";
import { Wave } from "@/components/wave";
import { LearnWelshBand } from "@/components/welsh/learn-page";
import { JoinBand } from "@/components/home/join-band";
import { PuffinCardOnly } from "@/components/site-state";
import { DonationBand } from "@/components/donations/shared";
import { RadioBand } from "@/components/radio/home-band";
import { ComingSoonBadge, SampleCard } from "@/components/pass/coming-soon";
import { getDictionary, isLocale, type Dictionary, type Locale } from "@/lib/i18n";
import { heroSlides } from "@/lib/home";
import { seasonOf } from "@/lib/sun";
import { pageAlternates } from "@/lib/page-meta";
import { href } from "@/lib/routes";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const { canonical, languages } = pageAlternates(locale);
  return { alternates: { canonical, languages: { ...languages, "x-default": "/" } } };
}

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);

  return (
    <>
      <HeroSlideshow slides={heroSlides} locale={locale} t={t}>
        <h1 className="text-balance text-4xl leading-[1.02] text-white drop-shadow-md sm:text-7xl">{t.home.heroTitle}</h1>
        <p className="mt-3 max-w-2xl text-white drop-shadow sm:mt-4 sm:text-xl">{t.home.heroBody}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href={href(locale, "places")} className="rounded-full bg-sun-400 px-6 py-3 text-lg font-bold text-sea-900 shadow-lg hover:bg-sun-300">
            {t.nav.places}
          </Link>
          <Link href={href(locale, "whats-on")} className="rounded-full border-2 border-white bg-sea-950/40 px-6 py-3 text-lg font-bold text-white backdrop-blur hover:bg-sea-950/60">
            {t.nav.whatsOn}
          </Link>
        </div>
      </HeroSlideshow>

      {/* The finder overlaps the waves, so it reads as part of the opening. */}
      <div className="relative z-10 mx-auto -mt-6 max-w-6xl space-y-14 px-4 pb-14 sm:-mt-12">
        <Finder locale={locale} t={t} />
        <TodayPanel locale={locale} t={t} />

        <ExploreBand locale={locale} t={t} />

        <OutAndAbout locale={locale} t={t} />

        <AdSlot placement="homepage" t={t} />
      </div>

      <Wave fill="var(--color-sand-100)" />
      <div className="-my-px bg-sand-100">
        <div className="mx-auto max-w-6xl px-4 py-12">
          <DayOutIdeas locale={locale} t={t} built={seasonOf(new Date())} />
        </div>
      </div>
      <Wave fill="var(--color-sand-100)" flip />

      <div className="mx-auto max-w-6xl space-y-16 px-4 py-12">
        <IslandLife locale={locale} t={t} />

        <LearnWelshBand locale={locale} t={t} />

        <DonationBand locale={locale} t={t} />

        <RadioBand locale={locale} t={t} />

        <PuffinCardOnly soon={<PuffinBand locale={locale} t={t} soon />}>
          <PuffinBand locale={locale} t={t} />
        </PuffinCardOnly>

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

      <Wave fill="var(--color-sea-900)" className="mt-4" />
      <div className="-my-px bg-sea-900">
        <div className="mx-auto max-w-6xl px-4 py-14">
          <NameStories locale={locale} t={t} />
        </div>
      </div>
      <Wave fill="var(--color-sea-900)" flip />

      <div className="mx-auto max-w-6xl px-4 py-12">
        <HandyToKnow locale={locale} t={t} />
      </div>

      <PhotoBackground photo="benllech" locale={locale} className="mt-4">
        <div className="mx-auto max-w-6xl px-4 py-20">
          <JoinBand locale={locale} t={t} />
        </div>
      </PhotoBackground>
    </>
  );
}

/** Introduces the Puffin Card, open or coming soon. */
function PuffinBand({ locale, t, soon = false }: { locale: Locale; t: Dictionary; soon?: boolean }) {
  return (
    <section aria-labelledby="pass-heading" className="grid items-center gap-8 overflow-hidden rounded-3xl bg-sun-400 p-6 shadow-sm sm:p-10 lg:grid-cols-[1fr_24rem]">
      <div>
        {soon && <p className="mb-3"><ComingSoonBadge t={t} /></p>}
        <h2 id="pass-heading" className="text-3xl text-sea-900 sm:text-4xl">{t.pass.home.title}</h2>
        <p className="mt-1 font-display text-xl font-semibold text-sea-900/80">{t.pass.otherName}</p>
        <p className="mt-3 max-w-xl text-lg text-sea-900">{soon ? t.pass.soon.body : t.pass.home.body}</p>
        <Link href={href(locale, "puffin-card")} className="mt-5 inline-block rounded-full bg-sea-900 px-6 py-3 text-lg font-bold text-white shadow hover:bg-teal-700">
          {t.pass.home.cta}
        </Link>
      </div>
      <SampleCard locale={locale} t={t} className="w-full rotate-[-4deg] drop-shadow-2xl" />
    </section>
  );
}

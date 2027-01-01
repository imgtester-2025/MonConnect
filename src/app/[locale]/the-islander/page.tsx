import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { IslanderPage, MagazineDetails, MagazineLine } from "@/components/magazine/islander-page";
import { PageHero } from "@/components/page-hero";
import { islanderInBuild } from "@/lib/env";
import { getDictionary, isLocale, locales } from "@/lib/i18n";
import { ISLANDER_SLUG } from "@/lib/magazine";
import { pageAlternates } from "@/lib/page-meta";
import { sharing } from "@/lib/share";

export const dynamicParams = false;
export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = getDictionary(locale);
  return {
    title: t.magazine.title,
    description: t.magazine.intro,
    alternates: pageAlternates(locale, ISLANDER_SLUG),
    ...sharing(locale, ISLANDER_SLUG),
    ...(!islanderInBuild && { robots: { index: false } }),
  };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <MagazineDetails>
      <PageHero photo="menai-bridge" locale={locale} title={t.magazine.title}
        subtitle={<MagazineLine locale={locale} t={t} word="otherName" />} intro={<MagazineLine locale={locale} t={t} word="strapline" />} />
      <div className="mx-auto max-w-6xl px-4 py-8">
        <IslanderPage locale={locale} t={t} />
      </div>
    </MagazineDetails>
  );
}

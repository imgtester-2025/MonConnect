import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CharityOff } from "@/components/charity-off";
import { DonatePage } from "@/components/donations/donate-page";
import { PageHero } from "@/components/page-hero";
import { CharityOnly } from "@/components/site-state";
import { charityInBuild } from "@/lib/env";
import { getDictionary, isLocale, locales } from "@/lib/i18n";
import { pageAlternates } from "@/lib/page-meta";

export const dynamicParams = false;
export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = getDictionary(locale);
  if (!charityInBuild) return { title: t.business.transparency.off.title, robots: { index: false } };
  return { title: t.donations.title, description: t.donations.intro, alternates: pageAlternates(locale, "donate") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <CharityOnly fallback={<CharityOff locale={locale} t={t} />}>
      <PageHero photo="coast-path-aberffraw" locale={locale} title={t.donations.title} intro={t.donations.intro} />
      <div className="mx-auto max-w-6xl px-4 py-8">
        <DonatePage locale={locale} t={t} />
      </div>
    </CharityOnly>
  );
}

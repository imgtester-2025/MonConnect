import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GuidePage } from "@/components/places/guide-page";
import { PageHero } from "@/components/page-hero";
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
  return { title: t.explore.guide.title, description: t.explore.guide.intro, alternates: pageAlternates(locale, "my-guide") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <>
      <PageHero photo="coast-path-aberffraw" locale={locale} title={t.explore.guide.title} intro={t.explore.guide.intro} />
      <div className="mx-auto max-w-6xl px-4 py-8">
        <GuidePage locale={locale} t={t} />
      </div>
    </>
  );
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LocalHistory } from "@/components/community/local-history";
import { PageHero } from "@/components/page-hero";
import { getDictionary, isLocale, locales } from "@/lib/i18n";

export const dynamicParams = false;
export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = getDictionary(locale);
  return {
    title: t.history.title,
    description: t.history.intro,
    alternates: { languages: { en: "/en/local-history/", cy: "/cy/local-history/" } },
  };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <>
      <PageHero photo="beaumaris-castle" locale={locale} title={t.history.title} intro={t.history.intro} />
      <div className="mx-auto max-w-6xl px-4 py-8">
        <LocalHistory locale={locale} t={t} />
      </div>
    </>
  );
}

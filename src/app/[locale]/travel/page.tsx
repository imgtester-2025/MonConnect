import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHero } from "@/components/page-hero";
import { TravelHub } from "@/components/travel/travel";
import { getDictionary, isLocale, locales } from "@/lib/i18n";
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
  return { title: t.travel.title, description: t.travel.intro, alternates: pageAlternates(locale, "travel"), ...sharing(locale, "travel") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <>
      <PageHero photo="holyhead-breakwater" locale={locale} title={t.travel.title} intro={t.travel.intro} />
      <div className="mx-auto max-w-5xl px-4 py-8">
        <TravelHub locale={locale} t={t} />
      </div>
    </>
  );
}

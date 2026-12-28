import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHero } from "@/components/page-hero";
import { PlacesList } from "@/components/places/places";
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
  return { title: t.places.sport.title, description: t.places.sport.intro, alternates: pageAlternates(locale, "sport-leisure"), ...sharing(locale, "sport-leisure") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <>
      <PageHero photo="rhosneigr" locale={locale} title={t.places.sport.title} intro={t.places.sport.intro} />
      <div className="mx-auto max-w-6xl px-4 py-8">
        <Suspense fallback={<p className="text-slate-600">{t.places.loading}</p>}>
          <PlacesList kind="sport" locale={locale} t={t} />
        </Suspense>
      </div>
    </>
  );
}

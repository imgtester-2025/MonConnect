import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CamerasPage } from "@/components/travel/cameras";
import { PageHero } from "@/components/page-hero";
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
  return {
    title: t.travel.cameras.title,
    description: t.travel.cameras.intro,
    alternates: pageAlternates(locale, "cameras"),
    ...sharing(locale, "cameras"),
  };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <>
      <PageHero photo="cemaes-harbour" locale={locale} title={t.travel.cameras.title} intro={t.travel.cameras.intro} />
      <div className="mx-auto max-w-6xl px-4 py-8">
        <CamerasPage locale={locale} t={t} />
      </div>
    </>
  );
}

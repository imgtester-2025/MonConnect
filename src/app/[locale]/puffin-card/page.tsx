import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHero } from "@/components/page-hero";
import { PassLanding } from "@/components/pass/landing";
import { getDictionary, isLocale, locales } from "@/lib/i18n";

export const dynamicParams = false;
export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = getDictionary(locale);
  return { title: t.pass.landing.title, description: t.pass.landing.intro, alternates: { languages: { en: "/en/puffin-card/", cy: "/cy/puffin-card/" } } };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <>
      <PageHero photo="south-stack" locale={locale} title={t.pass.landing.title} subtitle={t.pass.otherName} intro={t.pass.landing.intro} />
      <div className="mx-auto max-w-6xl px-4 py-10">
        <PassLanding locale={locale} t={t} />
      </div>
    </>
  );
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHero } from "@/components/page-hero";
import { RadioPage } from "@/components/radio/radio-page";
import { isRadioInBuild } from "@/lib/env";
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
    title: t.radio.title,
    description: t.radio.intro,
    ...(isRadioInBuild ? {} : { robots: { index: false } }),
    alternates: { languages: { en: "/en/radio/", cy: "/cy/radio/" } },
  };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <>
      <PageHero photo="cemaes-sunset" locale={locale} title={t.radio.title} intro={t.radio.intro} />
      <div className="mx-auto max-w-6xl px-4 py-8">
        <RadioPage locale={locale} t={t} />
      </div>
    </>
  );
}

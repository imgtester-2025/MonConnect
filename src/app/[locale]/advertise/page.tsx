import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Advertise } from "@/components/business/advertise";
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
    title: t.business.advertise.title,
    description: t.business.advertise.intro,
    alternates: pageAlternates(locale, "advertise"),
    ...sharing(locale, "advertise"),
  };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  const a = t.business.advertise;
  return (
    <>
      <PageHero photo="beaumaris-beach" locale={locale} title={a.title} intro={a.intro} />
      <div className="bg-sand-100">
        <div className="mx-auto max-w-6xl px-4 py-10">
          <Advertise locale={locale} t={t} />
        </div>
      </div>
    </>
  );
}

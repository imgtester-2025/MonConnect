import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MarketplacePage } from "@/components/marketplace/marketplace-page";
import { marketsInBuild } from "@/lib/env";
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
    title: t.modules.freebay.title,
    description: t.market.intro.freebay,
    alternates: pageAlternates(locale, "freebay"),
    ...sharing(locale, "freebay"),
    ...(marketsInBuild.freebay ? {} : { robots: { index: false } }),
  };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <MarketplacePage kind="freebay" locale={locale} t={getDictionary(locale)} photo="beaumaris-moorings" />;
}

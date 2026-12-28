import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CommunityList } from "@/components/community/list";
import { LocalHistoryCard } from "@/components/community/local-history";
import { LocalHelpCard } from "@/components/community/local-help";
import { LocalRadioCard } from "@/components/community/local-radio";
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
    title: t.community.title,
    description: t.community.intro,
    alternates: pageAlternates(locale, "communities"),
    ...sharing(locale, "communities"),
  };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <>
      <PageHero photo="benllech" locale={locale} title={t.community.title} intro={t.community.intro} />
      <div className="mx-auto max-w-6xl space-y-8 px-4 py-8">
        <LocalHelpCard locale={locale} t={t} />
        <LocalRadioCard t={t} />
        <LocalHistoryCard locale={locale} t={t} />
        <CommunityList locale={locale} t={t} />
      </div>
    </>
  );
}

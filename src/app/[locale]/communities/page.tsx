import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CommunityList } from "@/components/community/list";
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
    title: t.community.title,
    description: t.community.intro,
    alternates: { languages: { en: "/en/communities/", cy: "/cy/communities/" } },
  };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <>
      <PageHero photo="benllech" locale={locale} title={t.community.title} intro={t.community.intro} />
      <div className="mx-auto max-w-6xl px-4 py-8">
        <CommunityList locale={locale} t={t} />
      </div>
    </>
  );
}

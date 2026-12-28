import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { UpdatesList } from "@/components/news/updates";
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
  return { title: t.news.updates.title, description: t.modules.updates.body, alternates: pageAlternates(locale, "updates"), ...sharing(locale, "updates") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <>
      <PageHero photo="menai-bridge" locale={locale} title={t.news.updates.title} intro={t.news.updates.intro} />
      <div className="mx-auto max-w-4xl px-4 py-8">
        <UpdatesList locale={locale} t={t} />
      </div>
    </>
  );
}

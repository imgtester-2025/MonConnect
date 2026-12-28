import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LocalHelp } from "@/components/community/local-help";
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
    title: t.helpNear.title,
    description: t.helpNear.intro,
    alternates: pageAlternates(locale, "local-help"),
    ...sharing(locale, "local-help"),
  };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <>
      <PageHero photo="menai-bridge" locale={locale} title={t.helpNear.title} intro={t.helpNear.intro} />
      <div className="mx-auto max-w-6xl px-4 py-8">
        <LocalHelp locale={locale} t={t} />
      </div>
    </>
  );
}

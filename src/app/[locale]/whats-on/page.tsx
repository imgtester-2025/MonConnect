import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { WhatsOn } from "@/components/news/whats-on";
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
  return { title: t.news.whatsOn.title, description: t.news.whatsOn.intro, alternates: pageAlternates(locale, "whats-on"), ...sharing(locale, "whats-on") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <>
      <PageHero photo="cemaes-sunset" locale={locale} title={t.news.whatsOn.title} intro={t.news.whatsOn.intro} />
      <div className="mx-auto max-w-4xl px-4 py-8">
        <Suspense fallback={<p className="text-slate-600">{t.news.loading}</p>}>
          <WhatsOn locale={locale} t={t} />
        </Suspense>
      </div>
    </>
  );
}

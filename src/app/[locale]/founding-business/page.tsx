import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FoundingPage } from "@/components/business/founding";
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
    title: t.founding.page.title,
    description: t.founding.page.intro,
    alternates: pageAlternates(locale, "founding-business"),
    ...sharing(locale, "founding-business"),
  };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  const a = t.founding.page;
  return (
    <>
      <PageHero photo="cemaes-harbour" locale={locale} title={a.title} intro={a.intro} />
      <div className="bg-sand-100">
        <div className="mx-auto max-w-5xl px-4 py-10">
          <Suspense fallback={<p className="text-slate-600">{t.admin.common.loading}</p>}>
            <FoundingPage locale={locale} t={t} />
          </Suspense>
        </div>
      </div>
    </>
  );
}

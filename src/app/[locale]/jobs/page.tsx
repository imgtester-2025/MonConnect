import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { JobsBoard } from "@/components/jobs/board";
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
  return { title: t.jobs.title, description: t.jobs.intro, alternates: pageAlternates(locale, "jobs"), ...sharing(locale, "jobs") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <>
      <PageHero photo="beaumaris-moorings" locale={locale} title={t.jobs.title} intro={t.jobs.intro} />
      <div className="mx-auto max-w-4xl px-4 py-8">
        <Suspense fallback={<p className="text-slate-600">{t.jobs.loading}</p>}>
          <JobsBoard locale={locale} t={t} />
        </Suspense>
      </div>
    </>
  );
}

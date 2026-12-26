import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { JobForm } from "@/components/jobs/job-form";
import { getDictionary, isLocale, locales } from "@/lib/i18n";

export const dynamicParams = false;
export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return { title: getDictionary(locale).jobs.form.newTitle, robots: { index: false } };
}

// One static page; a job to edit comes from ?id= and is loaded in the browser.
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <div className="min-h-[calc(100vh-12rem)] bg-sand-100">
      <div className="mx-auto max-w-6xl px-4 py-8">
        <Suspense fallback={<p className="text-slate-600">{t.jobs.loading}</p>}>
          <JobForm locale={locale} t={t} />
        </Suspense>
      </div>
    </div>
  );
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BusinessPage } from "@/components/business/business-page";
import { getDictionary, isLocale } from "@/lib/i18n";
import { sharing } from "@/lib/share";

// One static page; the business comes from ?slug= and is loaded in the browser.
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return { title: getDictionary(locale).business.directory.title, ...sharing(locale, "businesses") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <div className="min-h-[calc(100vh-12rem)] bg-sand-100">
      <div className="mx-auto max-w-6xl px-4 py-8">
        <Suspense fallback={<p className="text-slate-600">{t.admin.common.loading}</p>}>
          <BusinessPage locale={locale} t={t} />
        </Suspense>
      </div>
    </div>
  );
}

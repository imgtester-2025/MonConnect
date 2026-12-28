import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BusRoutePage } from "@/components/travel/bus-route-page";
import { getDictionary, isLocale, locales } from "@/lib/i18n";
import { sharing } from "@/lib/share";

export const dynamicParams = false;
export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return { title: getDictionary(locale).travel.routes.title, ...sharing(locale, "travel") };
}

// One static page; the route comes from ?id= and is loaded in the browser.
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <div className="min-h-[calc(100vh-12rem)] bg-sand-100">
      <div className="mx-auto max-w-4xl px-4 py-8">
        <Suspense fallback={<p className="text-slate-600">{t.travel.loading}</p>}>
          <BusRoutePage locale={locale} t={t} />
        </Suspense>
      </div>
    </div>
  );
}

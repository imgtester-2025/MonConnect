import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { MemberPage } from "@/components/reviews/pages";
import { getDictionary, isLocale, locales } from "@/lib/i18n";

export const dynamicParams = false;
export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  // A member is a private person, so their name shouldn't come up in a web search.
  return { title: getDictionary(locale).reviews.title, robots: { index: false } };
}

// One static page; the record comes from ?id= and is loaded in the browser.
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <div className="min-h-[calc(100vh-12rem)] bg-sand-100">
      <div className="mx-auto max-w-4xl px-4 py-8">
        <Suspense fallback={<p className="text-slate-600">{t.travel.loading}</p>}>
          <MemberPage locale={locale} t={t} />
        </Suspense>
      </div>
    </div>
  );
}

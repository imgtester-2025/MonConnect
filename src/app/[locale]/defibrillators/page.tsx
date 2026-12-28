import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DefibFinder } from "@/components/defibs/defib-finder";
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
  const d = getDictionary(locale).defibs;
  return { title: d.title, description: d.description, alternates: pageAlternates(locale, "defibrillators"), ...sharing(locale, "defibrillators") };
}

// No photo at the top: in an emergency the 999 button and the map come first.
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <div className="mx-auto max-w-6xl px-4 py-5">
      <h1 className="mb-3 text-3xl text-sea-900 sm:text-4xl">{t.defibs.title}</h1>
      <DefibFinder locale={locale} t={t} />
    </div>
  );
}

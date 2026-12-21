import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PhotoBackground } from "@/components/photo-background";
import { TravelHub } from "@/components/travel/travel";
import { getDictionary, isLocale, locales } from "@/lib/i18n";

export const dynamicParams = false;
export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = getDictionary(locale);
  return { title: t.travel.title, description: t.travel.intro, alternates: { languages: { en: "/en/travel/", cy: "/cy/travel/" } } };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <>
      <PhotoBackground photo="holyhead-breakwater" locale={locale} priority wave>
        <div className="mx-auto max-w-6xl px-4 pt-14 pb-20 sm:pt-20 sm:pb-28">
          <h1 className="text-4xl font-bold text-white drop-shadow sm:text-5xl">{t.travel.title}</h1>
          <p className="mt-3 max-w-2xl text-lg text-sea-50 drop-shadow">{t.travel.intro}</p>
        </div>
      </PhotoBackground>
      <div className="mx-auto max-w-5xl px-4 py-8">
        <TravelHub locale={locale} t={t} />
      </div>
    </>
  );
}

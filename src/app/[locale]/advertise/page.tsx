import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Advertise } from "@/components/business/advertise";
import { PhotoBackground } from "@/components/photo-background";
import { getDictionary, isLocale, locales } from "@/lib/i18n";

export const dynamicParams = false;
export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = getDictionary(locale);
  return {
    title: t.business.advertise.title,
    description: t.business.advertise.intro,
    alternates: { languages: { en: "/en/advertise/", cy: "/cy/advertise/" } },
  };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  const a = t.business.advertise;
  return (
    <>
      <PhotoBackground photo="beaumaris-beach" locale={locale} priority wave>
        <div className="mx-auto max-w-6xl px-4 pt-14 pb-20 sm:pt-20 sm:pb-28">
          <h1 className="text-4xl font-bold text-white drop-shadow sm:text-5xl">{a.title}</h1>
          <p className="mt-3 max-w-3xl text-lg text-sea-50 drop-shadow">{a.intro}</p>
        </div>
      </PhotoBackground>
      <div className="bg-sand-100">
        <div className="mx-auto max-w-6xl px-4 py-10">
          <Advertise locale={locale} t={t} />
        </div>
      </div>
    </>
  );
}

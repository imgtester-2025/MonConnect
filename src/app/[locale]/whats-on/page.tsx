import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { WhatsOn } from "@/components/news/whats-on";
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
  return { title: t.news.whatsOn.title, description: t.news.whatsOn.intro, alternates: { languages: { en: "/en/whats-on/", cy: "/cy/whats-on/" } } };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <>
      <PhotoBackground photo="cemaes-sunset" locale={locale} priority wave>
        <div className="mx-auto max-w-6xl px-4 pt-14 pb-20 sm:pt-20 sm:pb-28">
          <h1 className="text-4xl font-bold text-white drop-shadow sm:text-5xl">{t.news.whatsOn.title}</h1>
          <p className="mt-3 max-w-2xl text-lg text-sea-50 drop-shadow">{t.news.whatsOn.intro}</p>
        </div>
      </PhotoBackground>
      <div className="mx-auto max-w-4xl px-4 py-8">
        <WhatsOn locale={locale} t={t} />
      </div>
    </>
  );
}

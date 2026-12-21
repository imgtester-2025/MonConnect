import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CommunityList } from "@/components/community/list";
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
    title: t.community.title,
    description: t.community.intro,
    alternates: { languages: { en: "/en/communities/", cy: "/cy/communities/" } },
  };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <>
      <PhotoBackground photo="benllech" locale={locale} priority wave>
        <div className="mx-auto max-w-6xl px-4 pt-14 pb-20 sm:pt-20 sm:pb-28">
          <h1 className="text-4xl font-bold text-white drop-shadow sm:text-5xl">{t.community.title}</h1>
          <p className="mt-3 max-w-2xl text-lg text-sea-50 drop-shadow">{t.community.intro}</p>
        </div>
      </PhotoBackground>
      <div className="mx-auto max-w-6xl px-4 py-8">
        <CommunityList locale={locale} t={t} />
      </div>
    </>
  );
}

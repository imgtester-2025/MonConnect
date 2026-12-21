import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BusinessDirectory } from "@/components/business/directory";
import { PhotoBackground } from "@/components/photo-background";
import { getDictionary, isLocale, locales } from "@/lib/i18n";
import { href } from "@/lib/routes";

export const dynamicParams = false;
export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = getDictionary(locale);
  return {
    title: t.business.directory.title,
    description: t.business.directory.intro,
    alternates: { languages: { en: "/en/businesses/", cy: "/cy/businesses/" } },
  };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  const d = t.business.directory;
  return (
    <>
      <PhotoBackground photo="beaumaris-seafront" locale={locale} priority wave>
        <div className="mx-auto max-w-6xl px-4 pt-14 pb-20 sm:pt-20 sm:pb-28">
          <h1 className="text-4xl font-bold text-white drop-shadow sm:text-5xl">{d.title}</h1>
          <p className="mt-3 max-w-2xl text-lg text-sea-50 drop-shadow">{d.intro}</p>
          <Link href={href(locale, "account/business")} className="mt-6 inline-block rounded-md bg-teal-600 px-5 py-2.5 font-semibold text-white shadow hover:bg-teal-700">
            {d.addBusiness}
          </Link>
        </div>
      </PhotoBackground>
      <div className="mx-auto max-w-6xl px-4 py-8">
        <Suspense fallback={<p className="text-slate-600">{t.admin.common.loading}</p>}>
          <BusinessDirectory locale={locale} t={t} />
        </Suspense>
      </div>
    </>
  );
}

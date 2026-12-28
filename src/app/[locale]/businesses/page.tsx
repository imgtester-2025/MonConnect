import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BusinessDirectory } from "@/components/business/directory";
import { PageHero } from "@/components/page-hero";
import { getDictionary, isLocale, locales } from "@/lib/i18n";
import { pageAlternates } from "@/lib/page-meta";
import { sharing } from "@/lib/share";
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
    alternates: pageAlternates(locale, "businesses"),
    ...sharing(locale, "businesses"),
  };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  const d = t.business.directory;
  return (
    <>
      <PageHero photo="beaumaris-seafront" locale={locale} title={d.title} intro={d.intro}>
        <Link href={href(locale, "account/business")} className="inline-block rounded-full bg-sun-400 px-6 py-3 text-lg font-bold text-sea-900 shadow-lg hover:bg-sun-300">
          {d.addBusiness}
        </Link>
      </PageHero>
      <div className="mx-auto max-w-6xl px-4 py-8">
        <Suspense fallback={<p className="text-slate-600">{t.admin.common.loading}</p>}>
          <BusinessDirectory locale={locale} t={t} />
        </Suspense>
      </div>
    </>
  );
}

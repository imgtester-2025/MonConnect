import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CharityOff } from "@/components/charity-off";
import { PhotoPanelPage } from "@/components/photo-panel-page";
import { CharityOnly } from "@/components/site-state";
import { Transparency } from "@/components/transparency";
import { charityInBuild } from "@/lib/env";
import { getDictionary, isLocale, locales } from "@/lib/i18n";
import { pageAlternates } from "@/lib/page-meta";

export const dynamicParams = false;
export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = getDictionary(locale);
  if (!charityInBuild) return { title: t.business.transparency.off.title, robots: { index: false } };
  return {
    title: t.business.transparency.title,
    description: t.business.transparency.rest,
    alternates: pageAlternates(locale, "transparency"),
  };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <CharityOnly fallback={<CharityOff locale={locale} t={t} />}>
      <PhotoPanelPage photo="menai-bridge" locale={locale} title={t.business.transparency.title} width="max-w-3xl">
        <div className="mt-4">
          <Transparency locale={locale} t={t} />
        </div>
      </PhotoPanelPage>
    </CharityOnly>
  );
}

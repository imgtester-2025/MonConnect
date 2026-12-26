import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Notice } from "@/components/auth/field";
import { PuffinCardOnly } from "@/components/site-state";
import { PhotoPanelPage } from "@/components/photo-panel-page";
import { puffinCardInBuild } from "@/lib/env";
import { PageHero } from "@/components/page-hero";
import { PassComingSoon } from "@/components/pass/coming-soon";
import { PassLanding } from "@/components/pass/landing";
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
  return { title: t.pass.landing.title, description: puffinCardInBuild === "soon" ? t.pass.soon.body : t.pass.landing.intro, ...(puffinCardInBuild !== "off" ? {} : { robots: { index: false } }), alternates: pageAlternates(locale, "puffin-card") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <PuffinCardOnly
      soon={
        <>
          <PageHero photo="south-stack" locale={locale} title={t.pass.landing.title} subtitle={t.pass.otherName} intro={t.pass.soon.body} />
          <div className="mx-auto max-w-6xl px-4 py-10">
            <PassComingSoon locale={locale} t={t} />
          </div>
        </>
      }
      fallback={
        <PhotoPanelPage photo="south-stack" locale={locale} title={t.pass.landing.title} width="max-w-lg">
          <Notice tone="info">{t.pass.off.body}</Notice>
        </PhotoPanelPage>
      }
    >
      <PageHero photo="south-stack" locale={locale} title={t.pass.landing.title} subtitle={t.pass.otherName} intro={t.pass.landing.intro} />
      <div className="mx-auto max-w-6xl px-4 py-10">
        <PassLanding locale={locale} t={t} />
      </div>
    </PuffinCardOnly>
  );
}

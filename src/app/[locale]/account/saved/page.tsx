import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SavedItems } from "@/components/marketplace/saved";
import { PhotoPanelPage } from "@/components/photo-panel-page";
import { getDictionary, isLocale } from "@/lib/i18n";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return { title: getDictionary(locale).market.saved.title, robots: { index: false } };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <PhotoPanelPage photo="cemaes-harbour" locale={locale} title={t.market.saved.title} width="max-w-6xl">
      <Suspense fallback={<p className="mt-4 text-slate-600">{t.admin.common.loading}</p>}>
        <SavedItems locale={locale} t={t} />
      </Suspense>
    </PhotoPanelPage>
  );
}

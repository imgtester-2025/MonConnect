import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ListingEditor } from "@/components/marketplace/listing-editor";
import { PhotoPanelPage } from "@/components/photo-panel-page";
import { getDictionary, isLocale } from "@/lib/i18n";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return { title: getDictionary(locale).market.editor.newTitle, robots: { index: false } };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <PhotoPanelPage photo="rhosneigr" locale={locale} title={t.market.editor.newTitle} width="max-w-3xl">
      <Suspense fallback={<p className="mt-4 text-slate-600">{t.admin.common.loading}</p>}>
        <ListingEditor locale={locale} t={t} />
      </Suspense>
    </PhotoPanelPage>
  );
}

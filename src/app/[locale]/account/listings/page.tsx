import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { MyListings } from "@/components/marketplace/my-listings";
import { PhotoPanelPage } from "@/components/photo-panel-page";
import { getDictionary, isLocale } from "@/lib/i18n";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return { title: getDictionary(locale).market.mine.title, robots: { index: false } };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <PhotoPanelPage photo="beaumaris-moorings" locale={locale} title={t.market.mine.title} width="max-w-4xl">
      <Suspense fallback={<p className="mt-4 text-slate-600">{t.admin.common.loading}</p>}>
        <MyListings locale={locale} t={t} />
      </Suspense>
    </PhotoPanelPage>
  );
}

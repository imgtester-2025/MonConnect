import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PhotoPanelPage } from "@/components/photo-panel-page";
import { Suspense } from "react";
import { SearchResults } from "@/components/search-results";
import { getDictionary, isLocale } from "@/lib/i18n";

// Every search makes a page of its own, so results stay out of search engines.
export const metadata: Metadata = { robots: { index: false } };

export default async function SearchPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <PhotoPanelPage photo="coast-path-aberffraw" locale={locale} title={t.search.label} width="max-w-3xl">
      <Suspense fallback={null}>
        <SearchResults locale={locale} t={t} />
      </Suspense>
    </PhotoPanelPage>
  );
}

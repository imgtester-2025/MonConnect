import { notFound } from "next/navigation";
import { PhotoPanelPage } from "@/components/photo-panel-page";
import { Suspense } from "react";
import { SearchResults } from "@/components/search-results";
import { getDictionary, isLocale } from "@/lib/i18n";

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

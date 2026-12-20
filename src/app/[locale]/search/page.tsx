import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SearchResults } from "@/components/search-results";
import { getDictionary, isLocale } from "@/lib/i18n";

export default async function SearchPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <section className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="text-3xl font-bold text-sea-900">{t.search.label}</h1>
      <Suspense fallback={null}>
        <SearchResults locale={locale} t={t} />
      </Suspense>
    </section>
  );
}

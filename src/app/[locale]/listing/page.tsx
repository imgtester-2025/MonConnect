import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ListingDetail } from "@/components/marketplace/listing-detail";
import { getDictionary, isLocale } from "@/lib/i18n";

// One static page; the listing id comes from ?id= and is loaded in the browser.
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = getDictionary(locale);
  return { title: `${t.nav.freebay} · ${t.nav.forSale}` };
}

export default async function ListingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <div className="min-h-[calc(100vh-12rem)] bg-sand-100">
      <div className="mx-auto max-w-6xl px-4 py-8">
        <Suspense fallback={<p className="text-slate-600">{t.admin.common.loading}</p>}>
          <ListingDetail locale={locale} t={t} />
        </Suspense>
      </div>
    </div>
  );
}

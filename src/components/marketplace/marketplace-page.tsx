import Link from "next/link";
import { Suspense } from "react";
import { MarketplaceBrowse } from "@/components/marketplace/browse";
import { MarketClosed, PageOpenOnly } from "@/components/marketplace/market-open";
import { PhotoPanelPage } from "@/components/photo-panel-page";
import { PageHero } from "@/components/page-hero";
import type { Dictionary, Locale } from "@/lib/i18n";
import { kindSlug, type ListingKind } from "@/lib/marketplace/model";
import type { PhotoKey } from "@/lib/photos";
import { href } from "@/lib/routes";

/** Freebay and For Sale share this page; only the kind and the photograph differ. */
export function MarketplacePage({ kind, locale, t, photo }: { kind: ListingKind; locale: Locale; t: Dictionary; photo: PhotoKey }) {
  const m = t.market;
  return (
    <PageOpenOnly
      slug={kindSlug[kind]}
      fallback={<PhotoPanelPage photo={photo} locale={locale} title={m.kinds[kind]} width="max-w-lg"><MarketClosed kind={kind} locale={locale} t={t} /></PhotoPanelPage>}
    >
      <PageHero photo={photo} locale={locale} title={m.kinds[kind]} intro={m.intro[kind]}>
        <Link
          href={`${href(locale, "account/listings/edit")}?kind=${kind}`}
          className="inline-block rounded-full bg-sun-400 px-6 py-3 text-lg font-bold text-sea-900 shadow-lg hover:bg-sun-300"
        >
          {m.post}
        </Link>
      </PageHero>
      <div className="mx-auto max-w-6xl px-4 py-8">
        {kind === "for_sale" && (
          <p role="note" className="mb-6 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">{m.noPayments}</p>
        )}
        <Suspense fallback={<p className="text-slate-600">{t.admin.common.loading}</p>}>
          <MarketplaceBrowse kind={kind} locale={locale} t={t} />
        </Suspense>
      </div>
    </PageOpenOnly>
  );
}

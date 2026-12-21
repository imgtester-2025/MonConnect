import Link from "next/link";
import { Suspense } from "react";
import { MarketplaceBrowse } from "@/components/marketplace/browse";
import { PhotoBackground } from "@/components/photo-background";
import type { Dictionary, Locale } from "@/lib/i18n";
import type { ListingKind } from "@/lib/marketplace/model";
import type { PhotoKey } from "@/lib/photos";
import { href } from "@/lib/routes";

/** Freebay and For Sale share this page; only the kind and the photograph differ. */
export function MarketplacePage({ kind, locale, t, photo }: { kind: ListingKind; locale: Locale; t: Dictionary; photo: PhotoKey }) {
  const m = t.market;
  return (
    <>
      <PhotoBackground photo={photo} locale={locale} priority wave>
        <div className="mx-auto max-w-6xl px-4 pt-14 pb-20 sm:pt-20 sm:pb-28">
          <h1 className="text-4xl font-bold text-white drop-shadow sm:text-5xl">{m.kinds[kind]}</h1>
          <p className="mt-3 max-w-2xl text-lg text-sea-50 drop-shadow">{m.intro[kind]}</p>
          <Link
            href={`${href(locale, "account/listings/edit")}?kind=${kind}`}
            className="mt-6 inline-block rounded-md bg-teal-600 px-5 py-2.5 font-semibold text-white shadow hover:bg-teal-700"
          >
            {m.post}
          </Link>
        </div>
      </PhotoBackground>
      <div className="mx-auto max-w-6xl px-4 py-8">
        {kind === "for_sale" && (
          <p role="note" className="mb-6 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">{m.noPayments}</p>
        )}
        <Suspense fallback={<p className="text-slate-600">{t.admin.common.loading}</p>}>
          <MarketplaceBrowse kind={kind} locale={locale} t={t} />
        </Suspense>
      </div>
    </>
  );
}

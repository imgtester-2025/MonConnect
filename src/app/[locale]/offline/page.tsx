import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDictionary, isLocale } from "@/lib/i18n";
import { href, withBase } from "@/lib/routes";

// Only for visitors with no signal.
export const metadata: Metadata = { robots: { index: false } };

export default async function OfflinePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <section className="mx-auto max-w-xl px-4 py-16 text-center">
      <h1 className="text-3xl font-bold text-sea-900">{t.offline.title}</h1>
      <p className="mt-4 text-slate-700">{t.offline.body}</p>
      <a href={withBase(href(locale))} className="mt-6 inline-block rounded bg-teal-600 px-4 py-2 font-semibold text-white">
        {t.offline.retry}
      </a>
    </section>
  );
}

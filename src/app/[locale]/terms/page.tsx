import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { OperatorDetails } from "@/components/legal/operator-details";
import { Sections } from "@/components/legal/sections";
import { PhotoPanelPage } from "@/components/photo-panel-page";
import { getDictionary, isLocale } from "@/lib/i18n";
import { pageAlternates } from "@/lib/page-meta";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const p = getDictionary(locale).legal.terms;
  return { title: p.title, description: p.intro, alternates: pageAlternates(locale, "terms") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  const p = t.legal.terms;
  return (
    <PhotoPanelPage photo="menai-bridge" locale={locale} title={p.title} width="max-w-3xl">
      <p className="mt-3 text-lg text-slate-700">{p.intro}</p>
      <p className="mt-1 text-sm text-slate-600">{t.legal.updated}</p>
      <Sections sections={p.sections} />
      <OperatorDetails t={t} />
    </PhotoPanelPage>
  );
}

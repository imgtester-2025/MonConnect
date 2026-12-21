import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PassScanner } from "@/components/pass/scanner";
import { PhotoPanelPage } from "@/components/photo-panel-page";
import { getDictionary, isLocale } from "@/lib/i18n";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return { title: getDictionary(locale).pass.scan.title, robots: { index: false, follow: false }, referrer: "no-referrer" };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <PhotoPanelPage photo="cemaes-harbour" locale={locale} title={t.pass.scan.title} width="max-w-lg">
      <PassScanner locale={locale} t={t} />
    </PhotoPanelPage>
  );
}

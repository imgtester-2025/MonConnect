import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MyPass } from "@/components/pass/my-pass";
import { PhotoPanelPage } from "@/components/photo-panel-page";
import { getDictionary, isLocale } from "@/lib/i18n";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return { title: getDictionary(locale).pass.mine.title, robots: { index: false } };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <PhotoPanelPage photo="south-stack-thrift" locale={locale} title={t.pass.mine.title} width="max-w-5xl">
      <MyPass locale={locale} t={t} />
    </PhotoPanelPage>
  );
}

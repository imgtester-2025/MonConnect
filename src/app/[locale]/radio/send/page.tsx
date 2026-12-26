import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PhotoPanelPage } from "@/components/photo-panel-page";
import { SendMusic } from "@/components/radio/send-music";
import { getDictionary, isLocale, locales } from "@/lib/i18n";
import { pageAlternates } from "@/lib/page-meta";

export const dynamicParams = false;
export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = getDictionary(locale);
  return { title: t.radio.send.title, description: t.radio.send.intro, alternates: pageAlternates(locale, "radio/send") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <PhotoPanelPage photo="cemaes-sunset" locale={locale} title={t.radio.send.title} width="max-w-3xl">
      <p className="mt-2 text-lg text-slate-700">{t.radio.send.intro}</p>
      <SendMusic locale={locale} t={t} />
    </PhotoPanelPage>
  );
}

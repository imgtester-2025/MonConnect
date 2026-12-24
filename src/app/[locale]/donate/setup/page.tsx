import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DonationSetup } from "@/components/donations/setup-page";
import { PhotoPanelPage } from "@/components/photo-panel-page";
import { getDictionary, isLocale, locales } from "@/lib/i18n";

export const dynamicParams = false;
export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  // The address holds the charity's private key, so it is kept from search engines and other sites.
  return { title: getDictionary(locale).donations.setup.title, robots: { index: false }, referrer: "no-referrer" };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <PhotoPanelPage photo="coast-path-aberffraw" locale={locale} title={t.donations.setup.title} width="max-w-2xl">
      <DonationSetup locale={locale} t={t} />
    </PhotoPanelPage>
  );
}

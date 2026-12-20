import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { VerifyInterest } from "@/components/interest/token-actions";
import { PhotoPanelPage } from "@/components/photo-panel-page";
import { getDictionary, isLocale } from "@/lib/i18n";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <PhotoPanelPage photo="benllech" locale={locale} title={t.interest.verifyTitle}>
      <Suspense fallback={null}>
        <VerifyInterest t={t} />
      </Suspense>
    </PhotoPanelPage>
  );
}

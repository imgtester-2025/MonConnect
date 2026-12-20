import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BusinessDashboard } from "@/components/business/dashboard";
import { PhotoPanelPage } from "@/components/photo-panel-page";
import { getDictionary, isLocale } from "@/lib/i18n";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return { title: getDictionary(locale).business.dashboard.title, robots: { index: false } };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <PhotoPanelPage photo="beaumaris-seafront" locale={locale} title={t.business.dashboard.title} width="max-w-5xl">
      <div className="mt-4">
        <Suspense fallback={<p className="text-slate-600">{t.admin.common.loading}</p>}>
          <BusinessDashboard locale={locale} t={t} />
        </Suspense>
      </div>
    </PhotoPanelPage>
  );
}

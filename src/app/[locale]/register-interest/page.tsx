import { notFound } from "next/navigation";
import { InterestForm } from "@/components/interest/interest-form";
import { PhotoPanelPage } from "@/components/photo-panel-page";
import { getDictionary, isLocale } from "@/lib/i18n";

export default async function RegisterInterestPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <PhotoPanelPage photo="benllech" locale={locale} title={t.interest.title} width="max-w-xl">
      <p className="mt-3 text-slate-700">{t.interest.intro}</p>
      <InterestForm locale={locale} t={t} />
    </PhotoPanelPage>
  );
}

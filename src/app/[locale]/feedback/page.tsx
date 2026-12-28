import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FeedbackForm } from "@/components/feedback/feedback-form";
import { YouSaid } from "@/components/feedback/you-said";
import { PhotoPanelPage } from "@/components/photo-panel-page";
import { getDictionary, isLocale } from "@/lib/i18n";
import { pageAlternates } from "@/lib/page-meta";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const f = getDictionary(locale).feedback;
  return { title: f.title, description: f.intro, alternates: pageAlternates(locale, "feedback") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <PhotoPanelPage photo="menai-bridge" locale={locale} title={t.feedback.title} width="max-w-2xl">
      <p className="mt-3 text-lg text-slate-700">{t.feedback.intro}</p>
      <FeedbackForm locale={locale} t={t} />
      <YouSaid locale={locale} t={t} />
    </PhotoPanelPage>
  );
}

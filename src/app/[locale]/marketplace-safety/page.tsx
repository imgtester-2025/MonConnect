import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PhotoPanelPage } from "@/components/photo-panel-page";
import { getDictionary, isLocale } from "@/lib/i18n";
import { pageAlternates } from "@/lib/page-meta";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = getDictionary(locale);
  return {
    title: t.market.safety.title,
    description: t.market.safety.intro,
    alternates: pageAlternates(locale, "marketplace-safety"),
  };
}

export default async function SafetyPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const s = getDictionary(locale).market.safety;
  return (
    <PhotoPanelPage photo="coast-path-aberffraw" locale={locale} title={s.title} width="max-w-3xl">
      <p className="mt-3 text-lg text-slate-700">{s.intro}</p>
      {Object.entries(s.sections).map(([key, section]) => (
        <section key={key} className="mt-6">
          <h2 className="text-xl font-bold text-sea-900">{section.title}</h2>
          <ul className="mt-2 list-disc space-y-1 pl-6 text-slate-800">
            {section.points.map((p) => <li key={p}>{p}</li>)}
          </ul>
        </section>
      ))}
      <p className="mt-6 rounded-md bg-sand-100 p-3 text-sm">{s.prohibited}</p>
    </PhotoPanelPage>
  );
}

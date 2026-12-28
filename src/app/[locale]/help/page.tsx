import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { OperatorDetails } from "@/components/legal/operator-details";
import { Sections } from "@/components/legal/sections";
import { PhotoPanelPage } from "@/components/photo-panel-page";
import { botCheckInBuild } from "@/lib/env";
import { getDictionary, isLocale } from "@/lib/i18n";
import { pageAlternates } from "@/lib/page-meta";
import { sharing } from "@/lib/share";
import { href } from "@/lib/routes";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const p = getDictionary(locale).legal.help;
  return { title: p.title, description: p.intro, alternates: pageAlternates(locale, "help"), ...sharing(locale, "help") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  const p = t.legal.help;
  return (
    <PhotoPanelPage photo="coast-path-aberffraw" locale={locale} title={p.title} width="max-w-3xl">
      <p className="mt-3 text-lg text-slate-700">{p.intro}</p>
      <Sections sections={p.sections} />
      <p className="mt-4"><Link className="font-semibold text-teal-700 underline" href={href(locale, "marketplace-safety")}>{t.market.safety.title}</Link></p>
      <section className="mt-6">
        <h2 className="text-xl font-bold text-sea-900">{p.contactTitle}</h2>
        <p className="mt-2">{p.contactNote}</p>
        <p className="mt-2">
          <Link className="font-semibold text-teal-700 underline" href={`${href(locale, "account/messages")}?box=team&new=1`}>{p.contactMember}</Link>
        </p>
        {botCheckInBuild && <p className="mt-2"><Link className="font-semibold text-teal-700 underline" href={href(locale, "feedback")}>{t.feedback.title}</Link></p>}
        <p className="mt-2 text-sm text-slate-700">{p.emergency}</p>
      </section>
      <OperatorDetails t={t} />
    </PhotoPanelPage>
  );
}

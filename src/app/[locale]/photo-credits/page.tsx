import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PhotoPanelPage } from "@/components/photo-panel-page";
import { allContentPhotos } from "@/lib/content-photos";
import { getDictionary, isLocale, locales } from "@/lib/i18n";
import { pageAlternates } from "@/lib/page-meta";
import { photos } from "@/lib/photos";

export const dynamicParams = false;
export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = getDictionary(locale);
  return {
    title: t.photos.title,
    description: t.photos.intro,
    alternates: pageAlternates(locale, "photo-credits"),
  };
}

interface Credit { key: string; title: string; author: string; license: string; licenseUrl: string; sourceUrl: string }

function Credits({ id, heading, intro, rows }: { id: string; heading: string; intro?: string; rows: Credit[] }) {
  const link = "text-teal-700 underline";
  return (
    <section aria-labelledby={id} className="mt-6">
      <h2 id={id} className="text-xl font-bold text-sea-900">{heading}</h2>
      {intro && <p className="mt-1 text-slate-700">{intro}</p>}
      <ul className="mt-2 divide-y divide-slate-200 text-sm">
        {rows.map((p) => (
          <li key={p.key} className="py-2">
            <a className={`font-semibold ${link}`} href={p.sourceUrl} target="_blank" rel="noopener noreferrer">{p.title}</a>
            <span className="block text-slate-700">
              {p.author} · <a className={link} href={p.licenseUrl} target="_blank" rel="license noopener noreferrer">{p.license}</a>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <PhotoPanelPage photo="coast-path-aberffraw" locale={locale} title={t.photos.title} width="max-w-3xl">
      <p className="mt-4">{t.photos.intro}</p>
      <p className="mt-2 text-slate-700">{t.photos.changes}</p>
      <Credits id="credits-places" heading={t.photos.places} rows={allContentPhotos(locale)} />
      <Credits id="credits-illustrations" heading={t.photos.illustrations} intro={t.photos.illustrationsIntro} rows={allContentPhotos(locale, "illustrations")} />
      <Credits id="credits-pages" heading={t.photos.pages} rows={Object.values(photos).map((p) => ({ ...p, title: p.place[locale] }))} />
      <section aria-labelledby="credits-logo-map" className="mt-6">
        <h2 id="credits-logo-map" className="text-xl font-bold text-sea-900">{t.photos.logoMap}</h2>
        <p className="mt-1 text-slate-700">{t.photos.logoMapText}</p>
        <p className="mt-2 text-sm text-slate-700">
          {t.photos.logoMapSource}{" "}
          <a className="text-teal-700 underline" href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/" target="_blank" rel="license noopener noreferrer">{t.photos.logoMapLicence}</a>
        </p>
      </section>
      <p className="mt-6 text-sm text-slate-700">{t.photos.wrong}</p>
    </PhotoPanelPage>
  );
}

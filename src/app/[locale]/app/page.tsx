import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { InstallPanel } from "@/components/app/install-panel";
import { PhotoBackground } from "@/components/photo-background";
import { getDictionary, isLocale, locales } from "@/lib/i18n";
import { steps } from "@/lib/install";

export const dynamicParams = false;
export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = getDictionary(locale);
  return { title: t.app.page.title, description: t.app.page.intro, alternates: { languages: { en: "/en/app/", cy: "/cy/app/" } } };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale).app.page;
  const groups = [
    { title: t.iphoneTitle, list: steps(t.iphoneSteps) },
    { title: t.androidTitle, list: steps(t.androidSteps) },
    { title: t.desktopTitle, list: steps(t.desktopSteps) },
  ];
  return (
    <>
      <PhotoBackground photo="rhosneigr" locale={locale} priority wave>
        <div className="mx-auto max-w-6xl px-4 pt-14 pb-20 sm:pt-20 sm:pb-28">
          <h1 className="text-4xl font-bold text-white drop-shadow sm:text-5xl">{t.title}</h1>
          <p className="mt-3 max-w-2xl text-lg text-sea-50 drop-shadow">{t.intro}</p>
        </div>
      </PhotoBackground>
      <div className="mx-auto max-w-6xl px-4 py-10">
        <InstallPanel t={getDictionary(locale).app} />
        <div className="mt-8 grid gap-6 md:grid-cols-3">
          {groups.map((g) => (
            <section key={g.title} className="rounded-3xl border-2 border-sea-100 bg-white p-6">
              <h2 className="font-display text-2xl font-semibold text-sea-900">{g.title}</h2>
              <ol className="mt-4 space-y-3">
                {g.list.map((step, i) => (
                  <li key={step} className="flex gap-3">
                    <span aria-hidden="true" className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-mint-100 font-display font-semibold text-teal-700">{i + 1}</span>
                    <span className="pt-1 text-slate-800">{step}</span>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
        <section className="mt-8 max-w-3xl">
          <h2 className="font-display text-2xl font-semibold text-sea-900">{t.offlineTitle}</h2>
          <p className="mt-2 text-slate-700">{t.offlineBody}</p>
        </section>
      </div>
    </>
  );
}

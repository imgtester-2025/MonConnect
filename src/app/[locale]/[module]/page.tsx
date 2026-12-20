import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ComingSoon } from "@/components/coming-soon";
import { getDictionary, isLocale, locales, type Locale } from "@/lib/i18n";
import { moduleRoutes } from "@/lib/routes";

export const dynamicParams = false;

// Sections with their own pages are excluded here.
const builtSections = new Set<string>(["freebay", "for-sale", "businesses", "advertise", "communities", "whats-on", "updates", "eat-drink", "places", "travel"]);
const comingSoonRoutes = moduleRoutes.filter((m) => !builtSections.has(m.slug));

export function generateStaticParams() {
  return locales.flatMap((locale) => comingSoonRoutes.map((m) => ({ locale, module: m.slug })));
}

function resolve(locale: string, slug: string) {
  if (!isLocale(locale)) return null;
  const route = comingSoonRoutes.find((m) => m.slug === slug);
  return route ? { t: getDictionary(locale), route } : null;
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string; module: string }> }): Promise<Metadata> {
  const { locale, module } = await params;
  const found = resolve(locale, module);
  if (!found) return {};
  return {
    title: found.t.modules[found.route.key].title,
    description: found.t.modules[found.route.key].body,
    alternates: { languages: { en: `/en/${module}/`, cy: `/cy/${module}/` } },
  };
}

export default async function ModulePage({ params }: { params: Promise<{ locale: string; module: string }> }) {
  const { locale, module } = await params;
  const found = resolve(locale, module);
  if (!found) notFound();
  const { t, route } = found;
  return (
    <ComingSoon
      t={t}
      locale={locale as Locale}
      title={t.modules[route.key].title}
      body={t.modules[route.key].body}
      phase={route.phase}
      photo={route.photo}
    />
  );
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHero } from "@/components/page-hero";
import { StoryOfWelsh } from "@/components/welsh/story-page";
import { getDictionary, isLocale, locales } from "@/lib/i18n";
import { pageAlternates } from "@/lib/page-meta";
import { sharing } from "@/lib/share";

export const dynamicParams = false;
export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = getDictionary(locale);
  return {
    title: t.welsh.story.title,
    description: t.welsh.story.intro,
    alternates: pageAlternates(locale, "story-of-welsh"),
    ...sharing(locale, "story-of-welsh"),
  };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <>
      <PageHero photo="coast-path-aberffraw" locale={locale} title={t.welsh.story.title} intro={t.welsh.story.intro} />
      <div className="mx-auto max-w-6xl px-4 py-8">
        <StoryOfWelsh locale={locale} t={t} />
      </div>
    </>
  );
}

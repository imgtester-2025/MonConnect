import { notFound } from "next/navigation";
import { ComingSoon } from "@/components/coming-soon";
import { getDictionary, isLocale } from "@/lib/i18n";

export default async function RegisterInterestPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <ComingSoon
      t={t}
      locale={locale}
      title={t.home.registerInterestTitle}
      body={t.home.registerInterestBody}
      phase={3}
      photo="benllech"
    />
  );
}

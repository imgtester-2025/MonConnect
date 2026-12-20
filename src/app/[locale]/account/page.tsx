import { notFound } from "next/navigation";
import { AccountOverview } from "@/components/auth/account-overview";
import { getDictionary, isLocale } from "@/lib/i18n";

export default async function AccountPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <section className="mx-auto max-w-2xl px-4 py-12">
      <h1 className="text-3xl font-bold text-sea-900">{t.account.title}</h1>
      <AccountOverview locale={locale} t={t} />
    </section>
  );
}

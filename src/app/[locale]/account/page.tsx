import { notFound } from "next/navigation";
import { PhotoPanelPage } from "@/components/photo-panel-page";
import { AccountOverview } from "@/components/auth/account-overview";
import { getDictionary, isLocale } from "@/lib/i18n";

export default async function AccountPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <PhotoPanelPage photo="beaumaris-beach" locale={locale} title={t.account.title} width="max-w-2xl">
      <AccountOverview locale={locale} t={t} />
    </PhotoPanelPage>
  );
}

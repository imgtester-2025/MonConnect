import { notFound } from "next/navigation";
import { PhotoPanelPage } from "@/components/photo-panel-page";
import { AccountOverview } from "@/components/auth/account-overview";
import { Strikes } from "@/components/auth/strikes";
import { PendingExchangeReviews } from "@/components/reviews/pages";
import { getDictionary, isLocale } from "@/lib/i18n";

export default async function AccountPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <PhotoPanelPage photo="beaumaris-beach" locale={locale} title={t.account.title} width="max-w-2xl">
      <div className="space-y-6">
        <PendingExchangeReviews locale={locale} t={t} />
        <AccountOverview locale={locale} t={t} />
        <Strikes locale={locale} t={t} />
      </div>
    </PhotoPanelPage>
  );
}

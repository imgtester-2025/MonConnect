import { notFound } from "next/navigation";
import { PhotoPanelPage } from "@/components/photo-panel-page";
import { SignInForm } from "@/components/auth/sign-in-form";
import { getDictionary, isLocale } from "@/lib/i18n";

export default async function SignInPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <PhotoPanelPage photo="south-stack-thrift" locale={locale} title={t.auth.signInTitle}>
      <SignInForm locale={locale} t={t} />
    </PhotoPanelPage>
  );
}

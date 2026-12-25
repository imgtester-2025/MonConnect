import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PhotoPanelPage } from "@/components/photo-panel-page";
import { SignUpForm } from "@/components/auth/sign-up-form";
import { getDictionary, isLocale } from "@/lib/i18n";

export default async function SignUpPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <PhotoPanelPage photo="south-stack-thrift" locale={locale} title={t.auth.signUpTitle}>
      <Suspense>
        <SignUpForm locale={locale} t={t} />
      </Suspense>
    </PhotoPanelPage>
  );
}

import { notFound } from "next/navigation";
import { SignInForm } from "@/components/auth/sign-in-form";
import { getDictionary, isLocale } from "@/lib/i18n";

export default async function SignInPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <section className="mx-auto max-w-md px-4 py-12">
      <h1 className="text-3xl font-bold text-sea-900">{t.auth.signInTitle}</h1>
      <SignInForm locale={locale} t={t} />
    </section>
  );
}

import { notFound } from "next/navigation";
import { SignUpForm } from "@/components/auth/sign-up-form";
import { getDictionary, isLocale } from "@/lib/i18n";

export default async function SignUpPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <section className="mx-auto max-w-md px-4 py-12">
      <h1 className="text-3xl font-bold text-sea-900">{t.auth.signUpTitle}</h1>
      <SignUpForm locale={locale} t={t} />
    </section>
  );
}

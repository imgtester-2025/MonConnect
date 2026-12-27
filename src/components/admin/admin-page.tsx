import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminShell } from "@/components/admin/admin-shell";
import type { AdminSection } from "@/lib/admin/access";
import { getDictionary, isLocale } from "@/lib/i18n";

export const adminMetadata: Metadata = { robots: { index: false, follow: false } };

/** Server wrapper for each admin route: resolves the locale, then hands over to the client shell. */
export async function renderAdminPage(
  params: Promise<{ locale: string }>,
  section: AdminSection,
  Section: React.ComponentType,
) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  return (
    <div className="min-h-dvh bg-slate-50">
      <AdminShell locale={locale} t={t} section={section}>
        <Section />
      </AdminShell>
    </div>
  );
}

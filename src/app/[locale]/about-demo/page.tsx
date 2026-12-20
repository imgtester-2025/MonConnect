import Link from "next/link";
import { notFound } from "next/navigation";
import { PhotoPanelPage } from "@/components/photo-panel-page";
import { getDictionary, isLocale } from "@/lib/i18n";
import { href } from "@/lib/routes";

export default async function AboutDemoPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  const points = [t.aboutDemo.point1, t.aboutDemo.point2, t.aboutDemo.point3, t.aboutDemo.point4];
  return (
    <PhotoPanelPage photo="south-stack-thrift" locale={locale} title={t.aboutDemo.title} width="max-w-3xl">
      <p className="mt-4 text-lg text-slate-700">{t.aboutDemo.intro}</p>
      <h2 className="mt-8 text-xl font-bold text-sea-900">{t.aboutDemo.pointsTitle}</h2>
      <ul className="mt-3 list-disc space-y-2 pl-6 text-slate-700">
        {points.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
      <Link
        href={href(locale, "register-interest")}
        className="mt-8 inline-block rounded-md bg-teal-600 px-5 py-3 font-semibold text-white hover:bg-teal-700"
      >
        {t.aboutDemo.cta}
      </Link>
    </PhotoPanelPage>
  );
}

import type { Metadata, Viewport } from "next";
import { Fredoka, Nunito } from "next/font/google";
import { notFound } from "next/navigation";
import "../globals.css";
import "../seasons/seasons.css";
import { ApprovalNotice } from "@/components/auth/approval-notice";
import { SiteAdSlot } from "@/components/business/site-ad-slot";
import { InstallPrompt } from "@/components/app/install-prompt";
import { OfflineNotice } from "@/components/app/offline-notice";
import { PublicOnly } from "@/components/public-only";
import { RadioBar } from "@/components/radio/radio-bar";
import { ServiceWorkerRegistration } from "@/components/service-worker-registration";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { SiteTheme } from "@/components/site-theme";
import { VisitCounter } from "@/components/visits/visit-counter";
import { marketsInBuild, publicEnv, searchEnginesAllowed } from "@/lib/env";
import { marketState } from "@/lib/marketplace/open";
import { withBase } from "@/lib/routes";
import { getDictionary, isLocale, locales } from "@/lib/i18n";
import { sharing } from "@/lib/share";
import { themeBootScript } from "@/lib/themes";

// Self-hosted at build time (no requests to Google from visitors). latin-ext covers ŵ and ŷ.
const fredoka = Fredoka({ subsets: ["latin", "latin-ext"], variable: "--font-fredoka", display: "swap" });
const nunito = Nunito({ subsets: ["latin", "latin-ext"], variable: "--font-body", display: "swap" });

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = getDictionary(locale);
  return {
    metadataBase: new URL(publicEnv.NEXT_PUBLIC_SITE_URL),
    title: { default: `${t.meta.siteName} | ${t.meta.tagline}`, template: `%s | ${t.meta.siteName}` },
    description: t.market.site[marketState(marketsInBuild)].description,
    applicationName: t.meta.siteName,
    manifest: withBase("/manifest.webmanifest"),
    // Setting any icon here switches off Next's automatic app/icon.svg link, so list them all.
    icons: {
      icon: [
        { url: withBase("/icon.svg"), sizes: "any", type: "image/svg+xml" },
        { url: withBase("/icons/icon-192.png"), sizes: "192x192", type: "image/png" },
      ],
      apple: [{ url: withBase("/icons/apple-touch-icon.png"), sizes: "180x180" }],
    },
    // Opens full screen when added to an iPhone or iPad home screen.
    appleWebApp: { capable: true, title: t.meta.siteName, statusBarStyle: "default" },
    // Set by an administrator (Admin → Settings). Private pages say noindex themselves.
    robots: searchEnginesAllowed ? undefined : { index: false, follow: false },
    // Pages with a picture of their own say so themselves (src/lib/share.ts).
    ...sharing(locale),
  };
}

export const viewport: Viewport = { themeColor: "#0b3954", width: "device-width", initialScale: 1 };

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);

  return (
    <html lang={locale === "cy" ? "cy" : "en-GB"} className={`${fredoka.variable} ${nunito.variable}`} suppressHydrationWarning>
      <body className="flex min-h-screen flex-col">
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-4 focus:py-2 focus:text-sea-900"
        >
          {t.nav.skipToContent}
        </a>
        <SiteHeader locale={locale} t={t} />
        <OfflineNotice t={t.app} />
        <ApprovalNotice locale={locale} t={t} />
        <SiteAdSlot placement="header" t={t} />
        <main id="main" className="relative flex-1">
          <PublicOnly locale={locale}><div aria-hidden="true" className="season-garland" /></PublicOnly>
          {children}
        </main>
        <SiteAdSlot placement="footer" t={t} />
        <PublicOnly locale={locale}><SiteFooter locale={locale} t={t} /></PublicOnly>
        <RadioBar locale={locale} t={t} />
        <SiteTheme />
        <VisitCounter />
        <ServiceWorkerRegistration />
        <PublicOnly locale={locale}><InstallPrompt locale={locale} t={t.app} /></PublicOnly>
      </body>
    </html>
  );
}

import Link from "next/link";
import { DonationsOnly } from "@/components/donations/shared";
import { PageOpenOnly } from "@/components/marketplace/market-open";
import { SocialLinks } from "@/components/social-links";
import { CharityOnly, PuffinCardOnly, RadioOnly } from "@/components/site-state";
import { ShopLink } from "@/components/site-theme";
import { Wave } from "@/components/wave";
import type { Dictionary, Locale } from "@/lib/i18n";
import { botCheckInBuild } from "@/lib/env";
import { href, moduleRoutes } from "@/lib/routes";

export function SiteFooter({ locale, t }: { locale: Locale; t: Dictionary }) {
  return (
    <footer className="season-footer mt-10 text-sea-100">
      <div className="relative"><div aria-hidden="true" className="season-scene" /><ShopLink label={t.footer.monutsLink} /></div>
      <Wave fill="var(--color-sea-950)" className="season-wave" />
      <div className="bg-sea-950">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <p className="font-display text-2xl font-semibold text-white">{t.meta.siteName}</p>
          <p className="mt-2 text-sm">{t.footer.about}</p>
          <SocialLinks t={t} />
        </div>
        <nav aria-label={t.meta.siteName}>
          <ul className="grid grid-cols-2 gap-2 text-sm">
            {moduleRoutes.map((item) => (
              <PageOpenOnly key={item.slug} slug={item.slug}>
                <li>
                  <Link className="hover:underline" href={href(locale, item.slug)}>
                    {t.nav[item.nav]}
                  </Link>
                </li>
              </PageOpenOnly>
            ))}
          </ul>
        </nav>
        <ul className="space-y-2 text-sm">
          <li><Link className="hover:underline" href={href(locale, "local-help")}>{t.helpNear.title}</Link></li>
          <li><Link className="hover:underline" href={href(locale, "local-history")}>{t.history.title}</Link></li>
          <li><Link className="hover:underline" href={href(locale, "learn-welsh")}>{t.welsh.title}</Link></li>
          <li><Link className="hover:underline" href={href(locale, "explore-anglesey")}>{t.nav.exploreMap}</Link></li>
          <li><Link className="hover:underline" href={href(locale, "cameras")}>{t.nav.cameras}</Link></li>
          <RadioOnly><li><Link className="hover:underline" href={href(locale, "radio")}>{t.radio.title}</Link></li></RadioOnly>
          <PuffinCardOnly soon={<li><Link className="hover:underline" href={href(locale, "puffin-card")}>{t.pass.soon.link}</Link></li>}>
            <li><Link className="hover:underline" href={href(locale, "puffin-card")}>{t.pass.nav}</Link></li>
          </PuffinCardOnly>
          <li><Link className="hover:underline" href={href(locale, "my-guide")}>{t.explore.guide.nav}</Link></li>
          <li><Link className="hover:underline" href={href(locale, "app")}>{t.app.nav}</Link></li>
          <DonationsOnly><li><Link className="hover:underline" href={href(locale, "donate")}>{t.donations.title}</Link></li></DonationsOnly>
          <CharityOnly><li><Link className="hover:underline" href={href(locale, "transparency")}>{t.business.transparency.title}</Link></li></CharityOnly>
          <li><Link className="hover:underline" href={href(locale, "photo-credits")}>{t.photos.title}</Link></li>
          <li><Link className="hover:underline" href={href(locale, "privacy")}>{t.footer.privacy}</Link></li>
          <li><Link className="hover:underline" href={href(locale, "terms")}>{t.footer.terms}</Link></li>
          <li><Link className="hover:underline" href={href(locale, "help")}>{t.footer.contact}</Link></li>
          {botCheckInBuild && <li><Link className="hover:underline" href={href(locale, "feedback")}>{t.feedback.title}</Link></li>}
        </ul>
      </div>
      </div>
    </footer>
  );
}

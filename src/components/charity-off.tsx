import { Notice } from "@/components/auth/field";
import { PhotoPanelPage } from "@/components/photo-panel-page";
import type { Dictionary, Locale } from "@/lib/i18n";

/** What a charity page shows at its address while the section is switched off. */
export function CharityOff({ locale, t }: { locale: Locale; t: Dictionary }) {
  const off = t.business.transparency.off;
  return (
    <PhotoPanelPage photo="menai-bridge" locale={locale} title={off.title} width="max-w-lg">
      <Notice tone="info">{off.body}</Notice>
    </PhotoPanelPage>
  );
}

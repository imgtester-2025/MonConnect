import { adminMetadata, renderAdminPage } from "@/components/admin/admin-page";
import { AdminMenuEditor } from "@/components/admin/menu-editor";
import { getDictionary } from "@/lib/i18n";
import { usualNames } from "@/lib/menu";

export const metadata = adminMetadata;

const usual = { en: usualNames(getDictionary("en")), cy: usualNames(getDictionary("cy")) };
const Section = () => <AdminMenuEditor usual={usual} />;

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return renderAdminPage(params, "menu", Section);
}

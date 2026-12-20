import { adminMetadata, renderAdminPage } from "@/components/admin/admin-page";
import { AdminSettings } from "@/components/admin/settings";

export const metadata = adminMetadata;

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return renderAdminPage(params, "settings", AdminSettings);
}

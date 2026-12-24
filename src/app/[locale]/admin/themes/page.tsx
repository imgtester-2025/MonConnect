import { adminMetadata, renderAdminPage } from "@/components/admin/admin-page";
import { AdminThemes } from "@/components/admin/themes";

export const metadata = adminMetadata;

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return renderAdminPage(params, "themes", AdminThemes);
}

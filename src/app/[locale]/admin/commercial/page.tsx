import { adminMetadata, renderAdminPage } from "@/components/admin/admin-page";
import { AdminCommercial } from "@/components/admin/commercial";

export const metadata = adminMetadata;

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return renderAdminPage(params, "commercial", AdminCommercial);
}

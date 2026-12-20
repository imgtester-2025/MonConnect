import { adminMetadata, renderAdminPage } from "@/components/admin/admin-page";
import { AdminAudit } from "@/components/admin/audit";

export const metadata = adminMetadata;

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return renderAdminPage(params, "audit", AdminAudit);
}

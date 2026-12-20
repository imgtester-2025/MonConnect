import { adminMetadata, renderAdminPage } from "@/components/admin/admin-page";
import { AdminProspects } from "@/components/admin/prospects";

export const metadata = adminMetadata;

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return renderAdminPage(params, "prospects", AdminProspects);
}

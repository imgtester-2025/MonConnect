import { adminMetadata, renderAdminPage } from "@/components/admin/admin-page";
import { AdminMembers } from "@/components/admin/members";

export const metadata = adminMetadata;

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return renderAdminPage(params, "members", AdminMembers);
}

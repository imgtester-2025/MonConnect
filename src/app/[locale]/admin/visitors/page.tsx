import { adminMetadata, renderAdminPage } from "@/components/admin/admin-page";
import { AdminVisitors } from "@/components/admin/visitors";

export const metadata = adminMetadata;

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return renderAdminPage(params, "visitors", AdminVisitors);
}

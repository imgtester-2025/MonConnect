import { adminMetadata, renderAdminPage } from "@/components/admin/admin-page";
import { AdminDashboard } from "@/components/admin/dashboard";

export const metadata = adminMetadata;

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return renderAdminPage(params, "dashboard", AdminDashboard);
}

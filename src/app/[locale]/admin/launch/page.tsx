import { adminMetadata, renderAdminPage } from "@/components/admin/admin-page";
import { AdminLaunch } from "@/components/admin/launch";

export const metadata = adminMetadata;

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return renderAdminPage(params, "launch", AdminLaunch);
}

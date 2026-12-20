import { adminMetadata, renderAdminPage } from "@/components/admin/admin-page";
import { AdminTravel } from "@/components/admin/travel";

export const metadata = adminMetadata;

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return renderAdminPage(params, "travel", AdminTravel);
}

import { adminMetadata, renderAdminPage } from "@/components/admin/admin-page";
import { AdminInterest } from "@/components/admin/interest";

export const metadata = adminMetadata;

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return renderAdminPage(params, "interest", AdminInterest);
}

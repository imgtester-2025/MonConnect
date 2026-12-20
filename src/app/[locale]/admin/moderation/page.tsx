import { adminMetadata, renderAdminPage } from "@/components/admin/admin-page";
import { AdminModeration } from "@/components/admin/moderation";

export const metadata = adminMetadata;

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return renderAdminPage(params, "moderation", AdminModeration);
}

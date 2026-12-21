import { adminMetadata, renderAdminPage } from "@/components/admin/admin-page";
import { AdminMessages } from "@/components/admin/messages";

export const metadata = adminMetadata;

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return renderAdminPage(params, "messages", AdminMessages);
}

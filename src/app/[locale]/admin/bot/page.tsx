import { adminMetadata, renderAdminPage } from "@/components/admin/admin-page";
import { AdminBot } from "@/components/admin/moderation-bot";

export const metadata = adminMetadata;

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return renderAdminPage(params, "bot", AdminBot);
}

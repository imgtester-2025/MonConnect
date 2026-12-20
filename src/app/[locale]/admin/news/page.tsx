import { adminMetadata, renderAdminPage } from "@/components/admin/admin-page";
import { AdminNews } from "@/components/admin/news";

export const metadata = adminMetadata;

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return renderAdminPage(params, "news", AdminNews);
}

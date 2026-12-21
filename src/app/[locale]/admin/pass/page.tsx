import { adminMetadata, renderAdminPage } from "@/components/admin/admin-page";
import { AdminPass } from "@/components/admin/pass";

export const metadata = adminMetadata;

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return renderAdminPage(params, "pass", AdminPass);
}

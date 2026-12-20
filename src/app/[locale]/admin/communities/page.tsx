import { adminMetadata, renderAdminPage } from "@/components/admin/admin-page";
import { AdminCommunities } from "@/components/admin/communities";

export const metadata = adminMetadata;

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return renderAdminPage(params, "communities", AdminCommunities);
}

import { adminMetadata, renderAdminPage } from "@/components/admin/admin-page";
import { AdminJobs } from "@/components/admin/jobs";

export const metadata = adminMetadata;

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return renderAdminPage(params, "jobs", AdminJobs);
}

import { adminMetadata, renderAdminPage } from "@/components/admin/admin-page";
import { AdminFeedback } from "@/components/admin/feedback";

export const metadata = adminMetadata;

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return renderAdminPage(params, "feedback", AdminFeedback);
}

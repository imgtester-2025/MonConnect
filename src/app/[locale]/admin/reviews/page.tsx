import { adminMetadata, renderAdminPage } from "@/components/admin/admin-page";
import { AdminReviews } from "@/components/admin/reviews";

export const metadata = adminMetadata;

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return renderAdminPage(params, "reviews", AdminReviews);
}

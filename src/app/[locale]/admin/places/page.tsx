import { adminMetadata, renderAdminPage } from "@/components/admin/admin-page";
import { AdminPlaces } from "@/components/admin/places";

export const metadata = adminMetadata;

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return renderAdminPage(params, "places", AdminPlaces);
}

import { adminMetadata, renderAdminPage } from "@/components/admin/admin-page";
import { AdminRadio } from "@/components/admin/radio";

export const metadata = adminMetadata;

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return renderAdminPage(params, "radio", AdminRadio);
}

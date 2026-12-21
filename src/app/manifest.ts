import type { MetadataRoute } from "next";
import { withBase } from "@/lib/routes";

export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Môn Connect",
    short_name: "Môn Connect",
    description: "Travel, local life and community classifieds for Anglesey",
    start_url: withBase("/"),
    scope: withBase("/"),
    display: "standalone",
    background_color: "#f1f9fc",
    theme_color: "#0b3954",
    icons: [{ src: withBase("/icon.svg"), sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}

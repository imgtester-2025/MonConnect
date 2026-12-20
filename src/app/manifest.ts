import type { MetadataRoute } from "next";

export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Môn Connect",
    short_name: "Môn Connect",
    description: "Travel, local life and community classifieds for Anglesey",
    start_url: "/",
    display: "standalone",
    background_color: "#f2f7fb",
    theme_color: "#0a2e4a",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}

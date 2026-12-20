"use client";

import { useEffect } from "react";
import { withBase } from "@/lib/routes";

export function ServiceWorkerRegistration() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register(withBase("/sw.js")).catch(() => {
      // Offline support is an enhancement; the site works without it.
    });
  }, []);
  return null;
}

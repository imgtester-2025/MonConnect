"use client";

import { useEffect } from "react";
import { negotiateLocale } from "@/lib/i18n/config";
import { withBase } from "@/lib/routes";
import { handoverHash, visitSource } from "@/lib/visits";
import { isStandalone } from "./app/use-install";

export function LocaleRedirect() {
  useEffect(() => {
    const saved = window.localStorage.getItem("mc-locale");
    const locale = saved === "cy" || saved === "en" ? saved : negotiateLocale(navigator.languages.join(","));
    const source = visitSource({ referrer: document.referrer, search: window.location.search, userAgent: navigator.userAgent, standalone: isStandalone() });
    window.location.replace(withBase(`/${locale}/`) + handoverHash(source));
  }, []);
  return null;
}

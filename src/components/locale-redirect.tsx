"use client";

import { useEffect } from "react";
import { negotiateLocale } from "@/lib/i18n/config";
import { withBase } from "@/lib/routes";

export function LocaleRedirect() {
  useEffect(() => {
    const saved = window.localStorage.getItem("mc-locale");
    const locale = saved === "cy" || saved === "en" ? saved : negotiateLocale(navigator.languages.join(","));
    window.location.replace(withBase(`/${locale}/`));
  }, []);
  return null;
}

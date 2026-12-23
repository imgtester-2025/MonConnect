"use client";

import { useEffect, useState } from "react";
import { format, type Dictionary } from "@/lib/i18n";

/**
 * Says plainly when the connection is gone, and when a page was shown from the copy saved earlier
 * (the service worker marks those with <meta name="mc-saved">), so nothing reads as current.
 */
export function OfflineNotice({ t }: { t: Dictionary["app"] }) {
  const [offline, setOffline] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [back, setBack] = useState(false);

  useEffect(() => {
    const saved = document.querySelector('meta[name="mc-saved"]')?.getAttribute("content");
    if (saved) {
      const when = new Date(saved);
      const locale = document.documentElement.lang || "en-GB";
      setSavedAt(Number.isNaN(when.getTime()) ? "" : when.toLocaleString(locale === "cy" ? ["cy-GB", "en-GB"] : "en-GB", { dateStyle: "medium", timeStyle: "short" }));
    }
    setOffline(!navigator.onLine);
    const goOffline = () => {
      setOffline(true);
      setBack(false);
    };
    const goOnline = () => {
      setOffline(false);
      setBack(true);
    };
    window.addEventListener("offline", goOffline);
    window.addEventListener("online", goOnline);
    return () => {
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("online", goOnline);
    };
  }, []);

  if (back && savedAt !== null) {
    return (
      <div role="status" className="bg-mint-100 px-4 py-2 text-center text-sm font-semibold text-teal-700">
        {t.offline.back}{" "}
        <button type="button" className="underline" onClick={() => window.location.reload()}>{t.offline.reload}</button>
      </div>
    );
  }
  if (!offline && savedAt === null) return null;
  return (
    <div role="status" className="border-b-2 border-sun-400 bg-sand-100 px-4 py-2 text-center text-sm font-semibold text-sea-900">
      {t.offline.banner}
      {savedAt ? ` ${format(t.offline.saved, { time: savedAt })}` : ""}
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import type { Dictionary } from "@/lib/i18n";
import { isStandalone, useInstall } from "./use-install";

/** On the "Get the app" page: an install button where the browser offers one, or "already installed". */
export function InstallPanel({ t }: { t: Dictionary["app"] }) {
  const { canPrompt, justInstalled, install } = useInstall();
  const [standalone, setStandalone] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => setStandalone(isStandalone()), []);

  if (standalone) return <p role="status" className="rounded-3xl bg-mint-100 p-5 font-semibold text-teal-700">{t.page.installed}</p>;
  if (done || justInstalled) return <p role="status" className="rounded-3xl bg-mint-100 p-5 font-semibold text-teal-700">{t.page.installedDone}</p>;
  if (!canPrompt) return null;
  return (
    <button
      type="button"
      onClick={async () => setDone(await install())}
      className="inline-flex items-center justify-center rounded-full bg-sun-400 px-6 py-3 font-display text-lg font-semibold text-sea-900 shadow-sm hover:bg-sun-300"
    >
      {t.page.installNow}
    </button>
  );
}

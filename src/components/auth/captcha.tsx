"use client";

import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import { botCheckInBuild, publicEnv } from "@/lib/env";
import type { Locale } from "@/lib/i18n";

interface TurnstileApi {
  render(el: HTMLElement, options: Record<string, unknown>): string;
  reset(id: string): void;
  remove(id: string): void;
}
declare global {
  interface Window { turnstile?: TurnstileApi }
}

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let loading: Promise<void> | null = null;

function loadTurnstile(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loading = null;
      s.remove();
      reject(new Error("turnstile"));
    };
    document.head.appendChild(s);
  });
  return loading;
}

/** True when a bot check is set up. Supabase must have CAPTCHA protection switched on with the matching secret. */
export const captchaEnabled = botCheckInBuild;

export interface CaptchaHandle { reset(): void }

/**
 * Cloudflare Turnstile. Renders nothing until a site key is configured. Each token works once, so reset after use.
 * `action` names the form, for a server that checks which one the token came from.
 */
export function Captcha({ ref, locale, action, onToken }: { ref?: Ref<CaptchaHandle>; locale: Locale; action?: string; onToken: (token: string | null) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const id = useRef<string | null>(null);
  const report = useRef(onToken);
  useEffect(() => {
    report.current = onToken;
  });

  useImperativeHandle(ref, () => ({
    reset() {
      report.current(null);
      if (id.current) window.turnstile?.reset(id.current);
    },
  }), []);

  useEffect(() => {
    if (!captchaEnabled) return;
    let active = true;
    loadTurnstile().then(() => {
      if (!active || !box.current || !window.turnstile) return;
      id.current = window.turnstile.render(box.current, {
        sitekey: publicEnv.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
        ...(action ? { action } : {}),
        // The usual box is at least 300px wide, which is more than a small phone has room for.
        size: box.current.clientWidth < 300 ? "compact" : "flexible",
        language: locale === "cy" ? "cy" : "en",
        callback: (token: string) => report.current(token),
        "expired-callback": () => report.current(null),
        "error-callback": () => report.current(null),
      });
    }).catch(() => undefined);
    return () => {
      active = false;
      if (id.current) window.turnstile?.remove(id.current);
      id.current = null;
    };
  }, [locale, action]);

  return captchaEnabled ? <div ref={box} data-captcha className="min-h-[65px]" /> : null;
}

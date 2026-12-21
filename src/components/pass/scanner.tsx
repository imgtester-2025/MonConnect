"use client";

import jsQR from "jsqr";
import { useCallback, useEffect, useRef, useState } from "react";
import { Notice } from "@/components/auth/field";
import { buttonSecondary } from "@/components/admin/ui";
import { pillPrimary } from "@/components/pass/landing";
import { ScanResult, type ScanResultData } from "@/components/pass/scan-result";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { isPassToken, SCANNER_STORAGE_KEY, tokenFromQr } from "@/lib/pass";
import { getSupabase } from "@/lib/supabase/client";

/** The business scanner: camera QR reading, then the business's own offer for the card. */
export function PassScanner({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const s = t.pass.scan;
  const [scanner, setScanner] = useState<string | null | undefined>(undefined);
  const [business, setBusiness] = useState<string | null | undefined>(undefined);
  const [camera, setCamera] = useState<"off" | "on" | "blocked" | "none">("off");
  const [token, setToken] = useState<string | null>(null);
  const [result, setResult] = useState<ScanResultData | null>(null);
  const [notPass, setNotPass] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const frame = useRef<number | null>(null);

  useEffect(() => {
    const fromLink = (new URLSearchParams(window.location.search).get("s") ?? "").toLowerCase();
    if (isPassToken(fromLink)) {
      window.localStorage.setItem(SCANNER_STORAGE_KEY, fromLink);
      setScanner(fromLink);
    } else {
      const saved = window.localStorage.getItem(SCANNER_STORAGE_KEY);
      setScanner(isPassToken(saved) ? saved : null);
    }
  }, []);
  useEffect(() => {
    if (!supabase || !scanner) return;
    supabase.rpc("pass_scan", { p_scanner: scanner, p_token: "" }).then(({ data }) => {
      const r = data as ScanResultData | null;
      if (r?.scanner) setBusiness(r.business ?? "");
      else {
        window.localStorage.removeItem(SCANNER_STORAGE_KEY);
        setBusiness(null);
      }
    });
  }, [supabase, scanner]);

  const stop = useCallback(() => {
    if (frame.current) cancelAnimationFrame(frame.current);
    frame.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    setCamera((c) => (c === "on" ? "off" : c));
  }, []);
  useEffect(() => stop, [stop]);

  const check = useCallback(async (cardToken: string) => {
    if (!supabase || !scanner) return;
    setToken(cardToken);
    const { data } = await supabase.rpc("pass_scan", { p_scanner: scanner, p_token: cardToken });
    setResult((data ?? { scanner: true, found: false }) as ScanResultData);
  }, [supabase, scanner]);

  async function start() {
    setNotPass(false);
    setResult(null);
    setToken(null);
    if (!navigator.mediaDevices?.getUserMedia) return setCamera("none");
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
    } catch {
      return setCamera("blocked");
    }
    setCamera("on");
    const el = video.current!;
    el.srcObject = stream.current;
    await el.play().catch(() => undefined);
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    const tick = () => {
      if (el.readyState >= 2 && el.videoWidth) {
        const scale = Math.min(1, 640 / el.videoWidth);
        canvas.width = Math.round(el.videoWidth * scale);
        canvas.height = Math.round(el.videoHeight * scale);
        ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
        const code = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: "dontInvert" });
        if (code?.data) {
          const found = tokenFromQr(code.data);
          if (found) {
            stop();
            void check(found);
            return;
          }
          setNotPass(true);
        }
      }
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  }

  if (!supabase) return <Notice tone="info">{t.market.unavailable}</Notice>;
  if (scanner === undefined || (scanner && business === undefined)) return <p className="mt-4 text-slate-600">{t.admin.common.loading}</p>;
  if (!scanner || business === null) return <Notice tone="error">{s.invalidLink}</Notice>;

  return (
    <div className="mt-2 space-y-4" data-pass-scanner>
      <p className="font-semibold text-teal-700">{format(s.business, { business: business ?? "" })}</p>
      {result && token ? (
        <ScanResult supabase={supabase} scanner={scanner} token={token} result={result} locale={locale} t={t} onAgain={() => void start()} />
      ) : (
        <>
          <p className="text-slate-700">{s.intro}</p>
          <div className={`overflow-hidden rounded-2xl bg-sea-950 ${camera === "on" ? "" : "hidden"}`}>
            <video ref={video} muted playsInline className="aspect-square w-full object-cover" aria-label={s.intro} />
          </div>
          {camera === "on"
            ? <button type="button" className={buttonSecondary} onClick={stop}>{s.stop}</button>
            : <button type="button" className={pillPrimary} onClick={() => void start()} data-pass-start>{s.start}</button>}
          {notPass && <p role="status" className="text-alert-700">{s.notPass}</p>}
          {camera === "blocked" && <Notice tone="error">{s.cameraBlocked}</Notice>}
          {camera === "none" && <Notice tone="info">{s.noCamera}</Notice>}
          <p className="text-sm text-slate-600">{s.savedHint}</p>
        </>
      )}
      <button type="button" className="text-sm text-slate-600 underline" onClick={() => {
        stop();
        window.localStorage.removeItem(SCANNER_STORAGE_KEY);
        setScanner(null);
      }}>{s.forget}</button>
    </div>
  );
}

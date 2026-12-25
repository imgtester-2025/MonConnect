"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { buttonSecondary } from "@/components/admin/ui";
import { useMemberId } from "@/components/marketplace/shared";
import { pillPrimary } from "@/components/pass/landing";
import { PassCard } from "@/components/pass/pass-card";
import { QrCode } from "@/components/pass/qr";
import { applicationColumns, ResidentStatus, type ApplicationRow } from "@/components/pass/resident-status";
import { usePassCatalogue } from "@/components/pass/use-catalogue";
import { errorText } from "@/lib/admin/access";
import { useSiteState } from "@/components/site-state";
import { publicEnv } from "@/lib/env";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { canRenew, categoryList, formatPrice, localName, longDate, monthYear, passState, verifyUrl, type CardKind, type PassCatalogue, type PassOrderStatus } from "@/lib/pass";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

interface PassRow {
  id: string; order_id: string; card_number: string; verify_token: string; categories: string[]; design_code: string;
  name_on_card: string; valid_from: string; valid_until: string; status: string; origin: string; kind: CardKind;
}
interface OrderRow {
  id: string; option_code: string; design_code: string; name_on_card: string; amount_pence: number; status: PassOrderStatus;
  created_at: string; origin: string; kind: CardKind; plastic: boolean;
}

export function MyPass({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const router = useRouter();
  const uid = useMemberId(supabase);
  const catalogue = usePassCatalogue(supabase);
  const { puffinCard, puffinSoon } = useSiteState();
  const [passes, setPasses] = useState<PassRow[] | null>(null);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [application, setApplication] = useState<ApplicationRow | null>(null);
  const [checkout, setCheckout] = useState<string | null>(null);
  const m = t.pass.mine;

  const load = useCallback(async () => {
    if (!supabase || !uid) return;
    const [p, o, a] = await Promise.all([
      supabase.from("passes").select("id, order_id, card_number, verify_token, categories, design_code, name_on_card, valid_from, valid_until, status, origin, kind")
        .eq("user_id", uid).order("valid_until", { ascending: false }),
      supabase.from("pass_orders").select("id, option_code, design_code, name_on_card, amount_pence, status, created_at, origin, kind, plastic")
        .eq("user_id", uid).order("created_at", { ascending: false }),
      supabase.from("resident_applications").select(applicationColumns)
        .eq("user_id", uid).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    setPasses((p.data ?? []) as PassRow[]);
    setOrders((o.data ?? []) as OrderRow[]);
    setApplication((a.data ?? null) as ApplicationRow | null);
  }, [supabase, uid]);

  useEffect(() => {
    setCheckout(new URLSearchParams(window.location.search).get("checkout"));
  }, []);
  useEffect(() => {
    if (uid === null) router.replace(href(locale, "account/sign-in"));
    else void load();
  }, [uid, load, router, locale]);
  // After paying, the card appears once Stripe's confirmation reaches us; check a few times.
  useEffect(() => {
    if (checkout !== "success") return;
    let tries = 0;
    const timer = window.setInterval(() => {
      tries += 1;
      void load();
      if (tries >= 6) window.clearInterval(timer);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [checkout, load]);

  if (!supabase || catalogue === "error") return <Notice tone="info">{t.market.unavailable}</Notice>;
  if (!passes || !catalogue) return <p className="mt-4 text-slate-600">{t.admin.common.loading}</p>;

  const current = passes.filter((p) => passState(p) === "active");
  const older = passes.filter((p) => passState(p) !== "active");

  const residentOpen = catalogue.resident.state === "open";
  const residentOrder = orders.some((o) => o.kind === "resident" && (o.status === "awaiting_payment" || o.status === "cancel_requested"));
  const residentCards = current.filter((p) => p.kind === "resident");
  const renewable = residentCards.length > 0 && residentCards.every((p) => canRenew(p.valid_until, catalogue.resident.renewal_days));

  if (!puffinCard && passes.length === 0 && orders.length === 0 && !application) return <Notice tone="info">{puffinSoon ? t.pass.soon.notice : t.pass.off.body}</Notice>;

  return (
    <div className="mt-4 space-y-10" data-pass-section={puffinCard ? "on" : "off"}>
      {checkout === "success" && <Notice tone="info">{m.checkoutSuccess}</Notice>}
      {checkout === "cancelled" && <Notice tone="info">{m.checkoutCancelled}</Notice>}
      {puffinCard && application && <ResidentStatus key={application.id} row={application} catalogue={catalogue} locale={locale} t={t} onChanged={load} />}
      {current.length === 0 && application?.status !== "awaiting_proof" && (
        <div className="space-y-4">
          <p className="text-slate-700">{m.none}</p>
          {puffinCard && (
            <div className="flex flex-wrap gap-3">
              {residentOpen && !residentOrder && <Link className={pillPrimary} href={href(locale, "account/puffin-card/resident")}>{t.pass.landing.residentCta}</Link>}
              {catalogue.ordering === "checkout" && <Link className={pillPrimary} href={href(locale, "account/puffin-card/order")}>{t.pass.landing.order}</Link>}
              {!residentOpen && catalogue.ordering !== "checkout" && <Link className={pillPrimary} href={href(locale, "puffin-card")}>{t.pass.home.cta}</Link>}
            </div>
          )}
        </div>
      )}
      {residentOpen && renewable && application?.status !== "awaiting_proof" && !residentOrder && (
        <p><Link className={pillPrimary} href={href(locale, "account/puffin-card/resident")} data-resident-renew>{t.pass.resident.renew}</Link></p>
      )}
      {current.map((p) => <LiveCard key={p.id} pass={p} catalogue={catalogue} locale={locale} t={t} />)}

      {orders.length > 0 && (
        <section aria-labelledby="pp-orders">
          <h2 id="pp-orders" className="text-xl font-bold text-sea-900">{m.ordersTitle}</h2>
          <ul className="mt-3 space-y-3">
            {orders.map((o) => <OrderItem key={o.id} order={o} catalogue={catalogue} locale={locale} t={t} onChanged={load} />)}
          </ul>
          {catalogue.ordering === "checkout" && current.some((p) => p.kind === "visitor") && (
            <p className="mt-4"><Link className="font-semibold text-teal-700 underline" href={href(locale, "account/puffin-card/order")}>{m.renew}</Link></p>
          )}
        </section>
      )}

      {older.length > 0 && (
        <section aria-label={m.expired}>
          <ul className="grid gap-4 sm:grid-cols-2">
            {older.map((p) => (
              <li key={p.id} className="opacity-70">
                <PassCard design={p.design_code} name={p.name_on_card} detail={format(t.pass.validTo, { date: monthYear(p.valid_until, locale) })}
                  chip={p.card_number} demo={p.origin === "demo"} resident={p.kind === "resident"} label={format(t.pass.cardLabel, { design: designName(catalogue, p.design_code, locale), name: p.name_on_card })} className="w-full" />
                <p className="mt-1 text-sm font-semibold text-slate-700">{passState(p) === "cancelled" ? m.cancelled : m.expired}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function designName(catalogue: PassCatalogue, code: string, locale: Locale): string {
  const d = catalogue.designs.find((x) => x.code === code);
  return d ? localName(d, locale) : code;
}

function LiveClock({ locale }: { locale: Locale }) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  if (!now) return null;
  return (
    <p className="flex items-center justify-center gap-2 font-display text-2xl font-semibold tabular-nums text-sea-900" data-pass-clock>
      <span aria-hidden="true" className="h-3 w-3 rounded-full bg-coral-500 motion-safe:animate-pulse" />
      {new Intl.DateTimeFormat(locale === "cy" ? ["cy-GB", "en-GB"] : "en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(now)}
    </p>
  );
}

function LiveCard({ pass, catalogue, locale, t }: { pass: PassRow; catalogue: PassCatalogue; locale: Locale; t: Dictionary }) {
  const m = t.pass.mine;
  const link = verifyUrl(publicEnv.NEXT_PUBLIC_SITE_URL, pass.verify_token, locale);
  return (
    <section aria-labelledby={`pp-${pass.id}`} className="grid gap-6 lg:grid-cols-[minmax(0,26rem)_1fr]" data-pass-live>
      <div>
        <PassCard design={pass.design_code} name={pass.name_on_card} detail={format(t.pass.validTo, { date: monthYear(pass.valid_until, locale) })}
          chip={pass.card_number} demo={pass.origin === "demo"} resident={pass.kind === "resident"}
          label={format(t.pass.cardLabel, { design: designName(catalogue, pass.design_code, locale), name: pass.name_on_card })}
          className="w-full drop-shadow-xl" />
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="font-semibold text-slate-600">{m.covers}</dt><dd>{categoryList(pass.categories, catalogue.categories, locale)}</dd>
          <dt className="font-semibold text-slate-600">{m.cardNumber}</dt><dd className="tabular-nums">{pass.card_number}</dd>
          <dt className="font-semibold text-slate-600">{m.validUntil}</dt><dd>{longDate(pass.valid_until, locale)}</dd>
        </dl>
      </div>
      <div className="rounded-2xl bg-white p-5 text-center shadow-md">
        <h2 id={`pp-${pass.id}`} className="text-xl font-bold text-sea-900">{m.liveTitle}</h2>
        <QrCode value={link} label={t.pass.admin.backText} className="mx-auto mt-3 h-48 w-48" />
        <LiveClock locale={locale} />
        <p className="mt-2 text-sm text-slate-600">{m.liveHint}</p>
        <Wallets pass={pass} catalogue={catalogue} t={t} />
      </div>
    </section>
  );
}

function Wallets({ pass, catalogue, t }: { pass: PassRow; catalogue: PassCatalogue; t: Dictionary }) {
  const m = t.pass.mine;
  const supabase = getSupabase();
  const [failed, setFailed] = useState(false);
  if (!catalogue.wallet_google && !catalogue.wallet_apple) return null;
  const base = `${publicEnv.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "")}/functions/v1/pass-wallet`;
  async function google() {
    const { data, error } = await supabase!.functions.invoke("pass-wallet", { body: { type: "google", token: pass.verify_token } });
    if (error || !data?.url) return setFailed(true);
    window.location.assign(data.url as string);
  }
  return (
    <div className="mt-4 space-y-2">
      <p className="font-semibold text-sea-900">{m.walletTitle}</p>
      <div className="flex flex-wrap justify-center gap-2">
        {catalogue.wallet_google && <button type="button" className="rounded-full bg-black px-4 py-2 text-sm font-semibold text-white" onClick={() => void google()}>{m.googleWallet}</button>}
        {catalogue.wallet_apple && <a className="rounded-full bg-black px-4 py-2 text-sm font-semibold text-white" href={`${base}?type=apple&t=${pass.verify_token}`}>{m.appleWallet}</a>}
      </div>
      {failed && <p role="alert" className="text-sm text-alert-700">{m.walletFailed}</p>}
    </div>
  );
}

/** Free and digital-only cards were never "paid, waiting to be printed". */
function orderLabel(order: OrderRow, t: Dictionary): string {
  if (order.status === "paid" && !order.plastic) return t.pass.resident.digitalReady;
  if (order.status === "paid" && order.amount_pence === 0) return t.pass.resident.toPrint;
  return t.pass.mine.orderStatus[order.status];
}

function OrderItem({ order, catalogue, locale, t, onChanged }: { order: OrderRow; catalogue: PassCatalogue; locale: Locale; t: Dictionary; onChanged: () => void }) {
  const m = t.pass.mine;
  const supabase = getSupabase();
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const option = catalogue.options.find((x) => x.code === order.option_code);
  const design = catalogue.designs.find((x) => x.code === order.design_code);
  async function cancel() {
    const { data, error } = await supabase!.rpc("pass_request_cancel", { p_order: order.id, p_reason: reason || null });
    if (error) return setNote(format(t.pass.order.failed, { message: errorText(error) }));
    setNote(data === "cancel_requested" ? m.cancelRequested : m.cancelledOk);
    setConfirming(false);
    onChanged();
  }
  async function pay() {
    const { data, error } = await supabase!.functions.invoke("pass-checkout", { body: { orderId: order.id, locale } });
    if (error || !String(data?.url ?? "").startsWith("https://checkout.stripe.com/")) return setNote(format(t.pass.order.failed, { message: data?.error === "billing_disabled" ? t.pass.order.billingOff : errorText(error) }));
    window.location.assign(data.url as string);
  }
  return (
    <li className="rounded-2xl bg-white p-4 shadow-sm" data-pass-order={order.status}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold text-sea-900">
          {order.kind === "resident" ? t.pass.landing.residentTitle : option ? localName(option, locale) : order.option_code} · {design ? localName(design, locale) : order.design_code} · {order.name_on_card}
        </p>
        <span className="text-sm font-semibold text-teal-700">{orderLabel(order, t)}</span>
      </div>
      <p className="text-sm text-slate-600">{longDate(order.created_at.slice(0, 10), locale)}{order.amount_pence > 0 && ` · ${formatPrice(order.amount_pence, locale)}`}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {order.status === "awaiting_payment" && (order.kind === "resident" ? catalogue.payments : catalogue.ordering === "checkout") && <button type="button" className={buttonSecondary} onClick={() => void pay()}>{m.payNow}</button>}
        {(order.status === "awaiting_payment" || order.status === "paid") && !confirming && (
          <button type="button" className={buttonSecondary} onClick={() => setConfirming(true)}>{m.cancel}</button>
        )}
      </div>
      {confirming && (
        <div className="mt-2 space-y-2">
          <label className="block text-sm font-medium">{m.cancelReason}
            <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          </label>
          <div className="flex gap-2">
            <button type="button" className={buttonSecondary} onClick={() => void cancel()}>{m.cancelConfirm}</button>
            <button type="button" className={buttonSecondary} onClick={() => setConfirming(false)}>{t.admin.common.cancel}</button>
          </div>
        </div>
      )}
      {note && <p role="status" className="mt-2 text-sm text-teal-700">{note}</p>}
    </li>
  );
}

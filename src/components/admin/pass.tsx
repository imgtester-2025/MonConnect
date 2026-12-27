"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { AdminTools } from "@/components/admin/admin-tools";
import { buttonPrimary, buttonSecondary, card, formatDate, ReasonField, useFeedback } from "@/components/admin/ui";
import { AdminResidents } from "@/components/admin/residents";
import { AdminCardInterest } from "@/components/admin/pass-interest";
import { inputClass } from "@/components/auth/field";
import { PassCard } from "@/components/pass/pass-card";
import { QrCode } from "@/components/pass/qr";
import { isValidReason } from "@/lib/admin/access";
import { publicEnv } from "@/lib/env";
import { format, getDictionary } from "@/lib/i18n";
import {
  categoryList, formatPrice, localName, monthYear, passOrderStatuses, printCsv, printLocale, verifyUrl,
  type CardKind, type PassCategory, type PassOrderStatus,
} from "@/lib/pass";

interface OptionRow { code: string; name_en: string; name_cy: string; categories: string[]; amount_pence: number | null; active: boolean; position: number }
interface DesignRow { code: string; name_en: string; name_cy: string; active: boolean; position: number }
interface OrderRow {
  kind: CardKind; plastic: boolean; added_by_admin: boolean;
  id: string; status: PassOrderStatus; option_code: string; categories: string[]; design_code: string; name_on_card: string;
  address_line1: string | null; address_line2: string | null; town: string | null; postcode: string | null; address_cleared_at: string | null;
  amount_pence: number; cancel_reason: string | null; paid_at: string | null; created_at: string; origin: string; member: string | null;
  card_number: string | null; verify_token: string | null; valid_until: string | null; pass_status: string | null;
}

/** Admin: prices, designs, the order queue and the print sheet for Puffin Cards. */
export function AdminPass() {
  const { supabase, t } = useAdmin();
  const a = t.pass.admin;
  const feedback = useFeedback(t);
  const [options, setOptions] = useState<OptionRow[] | null>(null);
  const [designs, setDesigns] = useState<DesignRow[]>([]);
  const [categories, setCategories] = useState<PassCategory[]>([]);
  const [status, setStatus] = useState<PassOrderStatus | "">("");
  const [orders, setOrders] = useState<OrderRow[] | null>(null);
  const [printing, setPrinting] = useState<OrderRow[] | null>(null);
  const [showPrint, setShowPrint] = useState(false);

  const loadConfig = useCallback(async () => {
    const [o, d, c] = await Promise.all([
      supabase.from("pass_options").select("code, name_en, name_cy, categories, amount_pence, active, position").eq("kind", "visitor").order("position"),
      supabase.from("pass_designs").select("code, name_en, name_cy, active, position").order("position"),
      supabase.from("pass_categories").select("code, name_en, name_cy, description_en, description_cy").order("position"),
    ]);
    setOptions((o.data ?? []) as OptionRow[]);
    setDesigns((d.data ?? []) as DesignRow[]);
    setCategories((c.data ?? []) as PassCategory[]);
  }, [supabase]);
  const loadOrders = useCallback(async () => {
    const [list, print] = await Promise.all([
      supabase.rpc("admin_pass_orders", { p_status: status || null, p_limit: 200 }),
      supabase.rpc("admin_pass_orders", { p_status: "printing", p_limit: 500 }),
    ]);
    if (list.error) return feedback.fail(list.error);
    setOrders(list.data as OrderRow[]);
    setPrinting((print.data ?? []) as OrderRow[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, status]);
  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);
  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  if (showPrint && printing) return <PrintSheet rows={printing} onClose={() => setShowPrint(false)} />;

  function downloadCsv() {
    if (!printing) return;
    const blob = new Blob([printCsv(printing, publicEnv.NEXT_PUBLIC_SITE_URL)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `puffin-card-print-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <p className="mb-3 max-w-prose text-sm text-slate-600">{a.intro}</p>
      {feedback.node}
      <AdminTools section="pass" panels={{
        orders: (
          <section className={card} aria-labelledby="pp-a-orders">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h2 id="pp-a-orders" className="text-lg font-bold text-sea-900">{a.ordersTitle}</h2>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={buttonPrimary} disabled={!printing?.length} onClick={() => setShowPrint(true)} data-pass-print>
                  {a.printSheet} ({printing?.length ?? 0})
                </button>
                <button type="button" className={buttonSecondary} disabled={!printing?.length} onClick={downloadCsv}>{a.downloadCsv}</button>
                <button type="button" className={buttonSecondary}
                  onClick={async () => {
                    const { data, error } = await supabase.rpc("admin_pass_clear_addresses");
                    if (error) return feedback.fail(error);
                    feedback.ok(format(a.cleared, { count: Number(data) }));
                    void loadOrders();
                  }}>{a.clearAddresses}</button>
              </div>
            </div>
            <label className="mt-3 block max-w-xs text-sm font-medium">{a.filter}
              <select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value as PassOrderStatus | "")}>
                <option value="">{a.allOpen}</option>
                {passOrderStatuses.map((s) => <option key={s} value={s}>{t.pass.mine.orderStatus[s]}</option>)}
              </select>
            </label>
            {orders && orders.length === 0 && <p className="mt-3 text-slate-600">{a.none}</p>}
            <ul className="mt-3 space-y-3">
              {orders?.map((o) => <OrderCard key={o.id} row={o} categories={categories} onChanged={loadOrders} />)}
            </ul>
          </section>
        ),
        residents: <AdminResidents designs={designs} onCardsChanged={loadOrders} />,
        partners: <AdminCardInterest />,
        options: (
          <section className={card} aria-labelledby="pp-a-options">
            <h2 id="pp-a-options" className="text-lg font-bold text-sea-900">{a.optionsTitle}</h2>
            <p className="text-sm text-slate-600">{a.priceHint}</p>
            <ul className="mt-3 space-y-4">
              {options?.map((o) => <OptionEditor key={o.code} row={o} categories={categories} onSaved={loadConfig} />)}
            </ul>
          </section>
        ),
        designs: (
          <section className={card} aria-labelledby="pp-a-designs">
            <h2 id="pp-a-designs" className="text-lg font-bold text-sea-900">{a.designsTitle}</h2>
            <DesignEditor designs={designs} onSaved={loadConfig} />
          </section>
        ),
        discount: <PartnerDiscount />,
        visits: <VisitStats />,
      }} />
    </>
  );
}

function OptionEditor({ row, categories, onSaved }: { row: OptionRow; categories: PassCategory[]; onSaved: () => void }) {
  const { supabase, t, locale } = useAdmin();
  const a = t.pass.admin;
  const feedback = useFeedback(t);
  const [price, setPrice] = useState(row.amount_pence === null ? "" : (row.amount_pence / 100).toFixed(2));
  const [active, setActive] = useState(row.active);
  const [reason, setReason] = useState("");
  const pence = price.trim() === "" ? null : Math.round(Number(price) * 100);
  const valid = pence === null || (Number.isFinite(pence) && pence >= 0 && pence <= 100000);
  return (
    <li className="rounded-lg border border-slate-200 p-3" data-admin-pass-option={row.code}>
      <p className="font-semibold">{localName(row, locale)}</p>
      <p className="text-sm text-slate-600">{categoryList(row.categories, categories, locale)}</p>
      <div className="mt-2 grid gap-3 sm:grid-cols-[10rem_auto_1fr_auto] sm:items-end">
        <label className="block text-sm font-medium">{a.price}
          <input className={inputClass} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm font-medium">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4" />{a.active}
        </label>
        <ReasonField t={t} id={`pp-opt-${row.code}`} value={reason} onChange={setReason} />
        <button type="button" className={buttonPrimary} disabled={!valid || !isValidReason(reason)}
          onClick={async () => {
            const { error } = await supabase.rpc("admin_pass_set_option", { p_code: row.code, p_amount_pence: pence, p_active: active, p_reason: reason });
            if (error) return feedback.fail(error);
            feedback.ok(t.admin.common.saved);
            setReason("");
            onSaved();
          }}>{t.admin.common.save}</button>
      </div>
      {pence !== null && valid && <p className="mt-1 text-sm text-slate-600">{format(t.pass.landing.perYear, { price: formatPrice(pence, locale) })}</p>}
      {feedback.node}
    </li>
  );
}

function DesignEditor({ designs, onSaved }: { designs: DesignRow[]; onSaved: () => void }) {
  const { supabase, t, locale } = useAdmin();
  const feedback = useFeedback(t);
  const [reason, setReason] = useState("");
  return (
    <div>
      <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {designs.map((d) => (
          <li key={d.code} className={d.active ? "" : "opacity-50"}>
            <PassCard design={d.code} name="" detail="" chip="PC" label={localName(d, locale)} className="w-full" />
            <label className="mt-1 flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={d.active} disabled={!isValidReason(reason)} className="h-4 w-4"
                onChange={async (e) => {
                  const { error } = await supabase.rpc("admin_pass_set_design", { p_code: d.code, p_active: e.target.checked, p_reason: reason });
                  if (error) return feedback.fail(error);
                  feedback.ok(t.admin.common.saved);
                  onSaved();
                }} />
              {localName(d, locale)}
            </label>
          </li>
        ))}
      </ul>
      <div className="mt-3 max-w-md"><ReasonField t={t} id="pp-designs" value={reason} onChange={setReason} /></div>
      {feedback.node}
    </div>
  );
}

function OrderCard({ row, categories, onChanged }: { row: OrderRow; categories: PassCategory[]; onChanged: () => void }) {
  const { supabase, t, locale } = useAdmin();
  const a = t.pass.admin;
  const feedback = useFeedback(t);
  const [reason, setReason] = useState("");
  async function setStatus(next: PassOrderStatus) {
    const { error } = await supabase.rpc("admin_pass_set_status", { p_order: row.id, p_status: next, p_reason: reason });
    if (error) return feedback.fail(error);
    feedback.ok(a.done);
    setReason("");
    onChanged();
  }
  const actions: { status: PassOrderStatus; label: string }[] = [];
  if (row.status === "paid") actions.push({ status: "printing", label: a.markPrinting });
  if (row.status === "printing") actions.push({ status: "posted", label: a.markPosted }, { status: "paid", label: a.backToPaid });
  if (row.status === "cancel_requested") actions.push({ status: "paid", label: a.backToPaid });
  if (["paid", "printing", "cancel_requested"].includes(row.status)) {
    actions.push(row.amount_pence > 0 ? { status: "refunded", label: a.refunded } : { status: "cancelled", label: a.cancelOrder });
  }
  return (
    <li className="rounded-lg border border-slate-200 p-3" data-admin-pass-order={row.status}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold">{row.name_on_card} · {row.card_number ?? "—"} {row.origin === "demo" && <span className="ml-1 rounded bg-sand-100 px-1.5 text-xs">{t.demo.badge}</span>}</p>
        <span className="text-sm font-semibold text-teal-700">{row.status === "paid" && row.amount_pence === 0 ? t.pass.resident.toPrint : t.pass.mine.orderStatus[row.status]}</span>
      </div>
      <p className="text-sm text-slate-600">
        {a.member}: {row.added_by_admin ? a.addedByAdmin : row.member ?? t.market.inbox.deletedMember} · {row.kind === "resident" ? t.pass.landing.residentTitle : categoryList(row.categories, categories, locale)} · {row.design_code}
        {row.amount_pence > 0 && ` · ${formatPrice(row.amount_pence, locale)}`}
        {row.paid_at && ` · ${format(a.paidOn, { date: formatDate(row.paid_at, locale) })}`}
      </p>
      <p className="mt-1 text-sm">
        <span className="font-medium">{a.address}:</span>{" "}
        {row.address_cleared_at ? a.addressCleared : [row.address_line1, row.address_line2, row.town, row.postcode].filter(Boolean).join(", ")}
      </p>
      {row.cancel_reason && <p className="mt-1 text-sm text-slate-700">{row.cancel_reason}</p>}
      {row.status === "cancel_requested" && row.amount_pence > 0 && <p className="mt-1 text-sm text-slate-600">{a.refundHint}</p>}
      {actions.length > 0 && (
        <div className="mt-2 space-y-2">
          <ReasonField t={t} id={`pp-o-${row.id}`} value={reason} onChange={setReason} />
          <div className="flex flex-wrap gap-2">
            {actions.map((x) => (
              <button key={x.status} type="button" className={buttonSecondary} disabled={!isValidReason(reason)} onClick={() => void setStatus(x.status)}>{x.label}</button>
            ))}
          </div>
        </div>
      )}
      {feedback.node}
    </li>
  );
}

/** Real-size card fronts and backs for orders being printed. Backs are mirrored so they line up when printed double-sided. */
function PrintSheet({ rows, onClose }: { rows: OrderRow[]; onClose: () => void }) {
  const { t } = useAdmin();
  const a = t.pass.admin;
  const site = publicEnv.NEXT_PUBLIC_SITE_URL;
  const perPage = 10;
  const pages: OrderRow[][] = [];
  for (let i = 0; i < rows.length; i += perPage) pages.push(rows.slice(i, i + perPage));
  const mirror = (page: OrderRow[]) => {
    const out: (OrderRow | null)[] = [];
    for (let i = 0; i < page.length; i += 2) out.push(page[i + 1] ?? null, page[i]);
    return out;
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 print:hidden">
        <button type="button" className={buttonPrimary} onClick={() => window.print()}>{a.printSheet}</button>
        <button type="button" className={buttonSecondary} onClick={onClose}>{t.admin.common.cancel}</button>
      </div>
      <p className="text-slate-700 print:hidden">{a.printIntro}</p>
      {rows.length === 0 ? <p>{a.printNone}</p> : (
        <div className="overflow-x-auto print:overflow-visible">
          <div className="pass-print-sheet w-fit bg-white">
            {pages.map((page, n) => (
              <div key={`f${n}`}>
                <div className="pass-print-page grid w-fit grid-cols-2 gap-[4mm] p-[2mm]" data-print-fronts>
                  {page.map((r) => (
                    <PassCard key={r.id} design={r.design_code} name={r.name_on_card}
                      detail={format(t.pass.validTo, { date: r.valid_until ? monthYear(r.valid_until, printLocale(r.design_code)) : "" })}
                      chip={r.card_number ?? ""} demo={r.origin === "demo"} resident={r.kind === "resident"} label={r.name_on_card} className="pass-print-card" />
                  ))}
                </div>
                <div className="pass-print-page grid w-fit grid-cols-2 gap-[4mm] p-[2mm]" data-print-backs>
                  {mirror(page).map((r, i) => r ? (
                    <div key={`b${r.id}`} className="pass-print-card flex items-center gap-[4mm] rounded-[3mm] border border-slate-300 p-[4mm]">
                      {r.verify_token && <QrCode value={verifyUrl(site, r.verify_token, printLocale(r.design_code))} label={a.backText} className="h-[38mm] w-[38mm] flex-none" />}
                      <div className="text-[8pt] leading-snug text-sea-900">
                        <p className="font-display text-[11pt] font-semibold">Puffin Card · Cerdyn Pâl</p>
                        <p className="mt-[1mm]">{getDictionary("en").pass.admin.backText}</p>
                        <p>{getDictionary("cy").pass.admin.backText}</p>
                        <p className="mt-[1mm] tabular-nums">{r.card_number}</p>
                      </div>
                    </div>
                  ) : <div key={`e${i}`} className="pass-print-card" />)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function PartnerDiscount() {
  const { supabase, t } = useAdmin();
  const a = t.pass.admin;
  const feedback = useFeedback(t);
  const [percent, setPercent] = useState("");
  const [months, setMonths] = useState("");
  useEffect(() => {
    supabase.from("site_settings").select("key, value").in("key", ["pass.partner_discount_percent", "pass.partner_discount_months"])
      .then(({ data }) => {
        for (const row of (data ?? []) as { key: string; value: unknown }[]) {
          if (row.key.endsWith("percent")) setPercent(String(row.value));
          else setMonths(String(row.value));
        }
      });
  }, [supabase]);
  const p = Number(percent);
  const m = Number(months);
  const valid = Number.isInteger(p) && p >= 0 && p <= 100 && Number.isInteger(m) && m >= 1 && m <= 36;
  return (
    <section className={card} aria-labelledby="pp-a-partner">
      <h2 id="pp-a-partner" className="text-lg font-bold text-sea-900">{a.partnerTitle}</h2>
      <p className="text-sm text-slate-600">{a.partnerIntro}</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="block w-32 text-sm font-medium">{a.partnerPercent}
          <input className={inputClass} inputMode="numeric" value={percent} onChange={(e) => setPercent(e.target.value)} />
        </label>
        <label className="block w-40 text-sm font-medium">{a.partnerMonths}
          <input className={inputClass} inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} />
        </label>
        <button type="button" className={buttonPrimary} disabled={!valid}
          onClick={async () => {
            const results = await Promise.all([
              supabase.from("site_settings").update({ value: p }).eq("key", "pass.partner_discount_percent"),
              supabase.from("site_settings").update({ value: m }).eq("key", "pass.partner_discount_months"),
            ]);
            const failed = results.find((r) => r.error);
            if (failed) return feedback.fail(failed.error);
            feedback.ok(t.admin.common.saved);
          }}>{t.admin.common.save}</button>
      </div>
      {feedback.node}
    </section>
  );
}

function VisitStats() {
  const { supabase, t } = useAdmin();
  const a = t.pass.admin;
  const [stats, setStats] = useState<{ last_30_days: number; total: number; businesses: { business: string; visits: number }[] } | null>(null);
  useEffect(() => {
    supabase.rpc("admin_pass_visit_stats").then(({ data }) => setStats(data as typeof stats));
  }, [supabase]);
  if (!stats) return null;
  return (
    <section className={card} aria-labelledby="pp-a-visits" data-admin-pass-visits>
      <h2 id="pp-a-visits" className="text-lg font-bold text-sea-900">{a.visitsTitle}</h2>
      <p className="mt-1">{format(a.visits30, { count: stats.last_30_days })} · {format(a.visitsTotal, { count: stats.total })}</p>
      {stats.businesses.length === 0 ? <p className="mt-1 text-slate-600">{a.visitsNone}</p> : (
        <ul className="mt-2 space-y-1 text-sm">
          {stats.businesses.map((b) => <li key={b.business}>{b.business}: <span className="font-semibold">{b.visits}</span></li>)}
        </ul>
      )}
    </section>
  );
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { buttonPrimary, buttonSecondary } from "@/components/admin/ui";
import {
  cardColumns, DemoBadge, fieldLabel, formatDay, listingHref, Price, StatusBadge, useMemberId, type CardListing,
} from "@/components/marketplace/shared";
import { useSiteState } from "@/components/site-state";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { availableActions, listingGroup, listingKinds, LISTING_CODE_NEEDED, type ExchangeStatus, type ListingAction, type ListingGroup } from "@/lib/marketplace/model";
import { pageOpen } from "@/lib/marketplace/open";
import { href } from "@/lib/routes";
import { byLabel } from "@/lib/sort";
import { getSupabase } from "@/lib/supabase/client";

interface Exchange {
  id: string;
  status: ExchangeStatus;
  seller_id: string | null;
  receiver_id: string | null;
  created_at: string;
  listing: { title: string } | null;
  seller: { display_name: string } | null;
  receiver: { display_name: string } | null;
}

export function MyListings({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const router = useRouter();
  const uid = useMemberId(supabase);
  const [rows, setRows] = useState<CardListing[] | null>(null);
  const [group, setGroup] = useState<ListingGroup>("live");
  const mi = t.market.mine;
  const { markets } = useSiteState();

  const load = useCallback(async () => {
    if (!supabase || !uid) return;
    const { data } = await supabase.from("marketplace_listings").select(cardColumns).eq("seller_id", uid)
      .order("updated_at", { ascending: false }).limit(200);
    setRows((data ?? []) as unknown as CardListing[]);
  }, [supabase, uid]);

  useEffect(() => {
    if (uid === null) router.replace(href(locale, "account/sign-in"));
    else void load();
  }, [uid, load, router, locale]);

  if (!supabase) return <Notice tone="info">{t.market.unavailable}</Notice>;
  if (!rows) return <p className="mt-4 text-slate-600">{t.admin.common.loading}</p>;

  const groups: ListingGroup[] = ["live", "pending", "finished"];
  const shown = rows.filter((r) => listingGroup(r.status) === group);

  return (
    <div className="mt-4 space-y-8">
      {pageOpen("account/listings/edit", markets) && <Link href={href(locale, "account/listings/edit")} className={`${buttonPrimary} inline-block`}>{t.market.post}</Link>}
      {listingKinds.filter((k) => !markets[k] && rows.some((r) => r.kind === k)).map((k) => (
        <Notice key={k} tone="info">{format(t.market.closed.yours, { section: t.market.kinds[k] })}</Notice>
      ))}
      <Exchanges uid={uid!} t={t} onChanged={load} />
      <section>
        <div role="tablist" aria-label={mi.title} className="flex gap-1 border-b border-slate-200">
          {groups.map((g) => (
            <button key={g} role="tab" type="button" aria-selected={group === g} onClick={() => setGroup(g)}
              className={`-mb-px border-b-2 px-3 py-2 text-sm font-semibold ${group === g ? "border-teal-600 text-teal-700" : "border-transparent text-slate-600"}`}>
              {mi[g]} ({rows.filter((r) => listingGroup(r.status) === g).length})
            </button>
          ))}
        </div>
        {shown.length === 0 && <p className="mt-4 text-slate-600">{mi.empty}</p>}
        <ul className="mt-4 space-y-3">
          {shown.map((r) => <MyListingRow key={r.id} listing={r} t={t} locale={locale} onChanged={load} />)}
        </ul>
      </section>
    </div>
  );
}

function MyListingRow({ listing, t, locale, onChanged }: { listing: CardListing; t: Dictionary; locale: Locale; onChanged: () => void }) {
  const supabase = getSupabase()!;
  const router = useRouter();
  const mi = t.market.mine;
  const expired = !!listing.expires_at && new Date(listing.expires_at) <= new Date() && ["published", "reserved"].includes(listing.status);
  const actions = availableActions(listing.status, expired);
  const [handOver, setHandOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function act(action: ListingAction) {
    setError(null);
    if (action === "edit") return router.push(`${href(locale, "account/listings/edit")}?id=${listing.id}`);
    if (action === "view") return router.push(listingHref(locale, listing.id));
    if (action === "handOver") return setHandOver((v) => !v);
    if (action === "delete" && !window.confirm(mi.confirmDelete)) return;
    setBusy(true);
    const result =
      action === "submit" ? await supabase.rpc("marketplace_submit_listing", { p_listing: listing.id })
      : action === "renew" ? await supabase.rpc("marketplace_renew_listing", { p_listing: listing.id })
      : action === "delete" ? await supabase.from("marketplace_listings").delete().eq("id", listing.id)
      : await supabase.from("marketplace_listings")
          .update({ status: action === "reserve" ? "reserved" : action === "unreserve" ? "published" : "withdrawn" })
          .eq("id", listing.id);
    setBusy(false);
    if (result.error?.code === LISTING_CODE_NEEDED) return router.push(`${href(locale, "account/listings/edit")}?id=${listing.id}&code=1`);
    if (result.error) return setError(result.error.message);
    // Not live yet: the listing's own page says why.
    if (action === "submit" && result.data !== "published") return router.push(`${href(locale, "account/listings/edit")}?id=${listing.id}`);
    onChanged();
  }

  return (
    <li className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold text-sea-900">
          {listing.title} {listing.origin === "demo" && <DemoBadge t={t} />}
        </p>
        <span className="font-bold text-teal-700">
          <Price t={t} locale={locale} kind={listing.kind} pence={listing.price_pence} type={listing.price_type} />
        </span>
      </div>
      <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-600">
        <StatusBadge t={t} status={expired ? "expired" : listing.status} />
        <span>{t.market.kinds[listing.kind]}</span>
        {listing.expires_at && !expired && ["published", "reserved"].includes(listing.status) && (
          <span>{format(t.market.detail.expires, { date: formatDay(listing.expires_at, locale) })}</span>
        )}
        {expired && <span>{mi.expiredNote}</span>}
      </p>
      {actions.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {actions.map((a) => (
            <button key={a} type="button" disabled={busy} onClick={() => void act(a)}
              className={a === "submit" || (a === "renew" && (expired || listing.status === "expired")) ? buttonPrimary : buttonSecondary}>
              {mi.actions[a]}
            </button>
          ))}
        </div>
      )}
      {handOver && <HandOver listingId={listing.id} locale={locale} t={t} onDone={onChanged} />}
      {error && <p role="alert" className="mt-2 text-sm text-alert-700">{error}</p>}
    </li>
  );
}

function HandOver({ listingId, locale, t, onDone }: { listingId: string; locale: Locale; t: Dictionary; onDone: () => void }) {
  const supabase = getSupabase()!;
  const mi = t.market.mine;
  const [buyers, setBuyers] = useState<{ id: string; name: string }[] | null>(null);
  const [choice, setChoice] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase.from("conversations").select("buyer_id, buyer:profiles!conversations_buyer_id_fkey(display_name)")
      .eq("listing_id", listingId)
      .then(({ data }) => {
        const list = ((data ?? []) as unknown as { buyer_id: string | null; buyer: { display_name: string } | null }[])
          .filter((c) => c.buyer_id)
          .map((c) => ({ id: c.buyer_id!, name: c.buyer?.display_name ?? t.market.inbox.deletedMember }));
        setBuyers(list);
      });
  }, [supabase, listingId, t]);

  if (!buyers) return null;
  return (
    <div className="mt-3 space-y-2 rounded-md bg-sand-100 p-3">
      <p className="font-medium">{mi.handOverTitle}</p>
      {buyers.length === 0 ? (
        <p className="text-sm">{mi.handOverNone}</p>
      ) : (
        <>
          <p className="text-sm text-slate-700">{mi.handOverHint}</p>
          <select value={choice} onChange={(e) => setChoice(e.target.value)} className={inputClass} aria-label={mi.handOverTitle}>
            <option value="">—</option>
            {byLabel(buyers, (b) => b.name, locale).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <button type="button" className={buttonPrimary} disabled={!choice}
            onClick={async () => {
              const { error: err } = await supabase.rpc("marketplace_record_exchange", { p_listing: listingId, p_receiver: choice });
              if (err) return setError(err.message);
              onDone();
            }}>
            {mi.handOverConfirm}
          </button>
        </>
      )}
      {error && <p role="alert" className="text-sm text-alert-700">{error}</p>}
    </div>
  );
}

function Exchanges({ uid, t, onChanged }: { uid: string; t: Dictionary; onChanged: () => void }) {
  const supabase = getSupabase()!;
  const mi = t.market.mine;
  const [rows, setRows] = useState<Exchange[] | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from("marketplace_exchanges")
      .select(
        "id, status, seller_id, receiver_id, created_at, listing:marketplace_listings(title), " +
        "seller:profiles!marketplace_exchanges_seller_id_fkey(display_name), receiver:profiles!marketplace_exchanges_receiver_id_fkey(display_name)",
      )
      .or(`seller_id.eq.${uid},receiver_id.eq.${uid}`)
      .order("created_at", { ascending: false })
      .limit(50);
    setRows((data ?? []) as unknown as Exchange[]);
  }, [supabase, uid]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!rows || rows.length === 0) return null;
  return (
    <section aria-labelledby="exchanges-heading">
      <h2 id="exchanges-heading" className="text-lg font-bold text-sea-900">{mi.exchangesTitle}</h2>
      <ul className="mt-2 space-y-3">
        {rows.map((x) => (
          <ExchangeRow key={x.id} exchange={x} uid={uid} t={t} onChanged={() => { void load(); onChanged(); }} />
        ))}
      </ul>
    </section>
  );
}

function ExchangeRow({ exchange, uid, t, onChanged }: { exchange: Exchange; uid: string; t: Dictionary; onChanged: () => void }) {
  const supabase = getSupabase()!;
  const mi = t.market.mine;
  const [note, setNote] = useState("");
  const [mode, setMode] = useState<"dispute" | "cancel" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const title = exchange.listing?.title ?? "—";
  const receiving = exchange.receiver_id === uid;
  const other = (receiving ? exchange.seller : exchange.receiver)?.display_name ?? t.market.inbox.deletedMember;

  async function run(fn: string, args: Record<string, unknown>) {
    setError(null);
    const { error: err } = await supabase.rpc(fn, args);
    if (err) return setError(err.message);
    onChanged();
  }

  return (
    <li className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <p>{receiving ? format(mi.exchangeReceived, { seller: other, title }) : format(mi.exchangeGave, { receiver: other, title })}</p>
      <p className="mt-1 text-sm font-medium text-slate-600">{mi.exchangeStatuses[exchange.status]}</p>
      {exchange.status === "pending" && (
        <div className="mt-3 space-y-2">
          <div className="flex flex-wrap gap-2">
            {receiving ? (
              <>
                <button type="button" className={buttonPrimary} onClick={() => void run("marketplace_respond_exchange", { p_exchange: exchange.id, p_confirm: true })}>
                  {mi.confirm}
                </button>
                <button type="button" className={buttonSecondary} onClick={() => setMode("dispute")}>{mi.dispute}</button>
              </>
            ) : (
              <button type="button" className={buttonSecondary} onClick={() => setMode("cancel")}>{mi.cancel}</button>
            )}
          </div>
          {mode && (
            <form className="space-y-2" onSubmit={(e) => {
              e.preventDefault();
              void (mode === "dispute"
                ? run("marketplace_respond_exchange", { p_exchange: exchange.id, p_confirm: false, p_note: note })
                : run("marketplace_cancel_exchange", { p_exchange: exchange.id, p_reason: note }));
            }}>
              <label className={fieldLabel}>
                {mode === "dispute" ? mi.disputeNote : mi.cancelReason}
                <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className={inputClass} />
              </label>
              <button type="submit" className={buttonSecondary} disabled={note.trim().length < 3}>{t.admin.common.confirm}</button>
            </form>
          )}
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-alert-700">{error}</p>}
    </li>
  );
}

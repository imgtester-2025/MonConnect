"use client";

import { useCallback, useEffect, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { buttonPrimary, buttonSecondary, formatDate } from "@/components/admin/ui";
import { AdvertMaker, useAdvertSpaces } from "@/components/business/advert-maker";
import type { OrgContext } from "@/components/business/dashboard";
import {
  AD_CREATIVES_BUCKET, CategorySelect, creativeStorageUrl, loadBusinessOptions, type CategoryOption, type Option,
} from "@/components/business/shared";
import { DemoBadge, fieldLabel, localName, type Named } from "@/components/marketplace/shared";
import { errorText } from "@/lib/admin/access";
import {
  campaignActions, creativeFits, creativeProblem, creativeSrc, has, isoFromLocal, type CampaignStatus, type PlacementSize,
} from "@/lib/business/model";
import { advertState } from "@/lib/business/advert-maker";
import { format } from "@/lib/i18n";
import { imageExtension } from "@/lib/marketplace/model";
import { byName } from "@/lib/sort";
import { getSupabase } from "@/lib/supabase/client";

interface Placement extends PlacementSize, Named {
  code: string;
}

interface Campaign {
  id: string;
  name: string;
  placement_code: string;
  status: CampaignStatus;
  starts_at: string;
  ends_at: string;
  moderation_note: string | null;
  booked_by_admin: boolean;
  automatic: boolean;
  any_space: boolean;
  ready_at: string | null;
  waiting_since: string | null;
  origin: "genuine" | "demo";
  ads: { id: string; image_path: string; width: number; height: number; alt_text: string; destination_url: string }[];
}

export function sizesLabel(p: PlacementSize): string {
  return [`${p.width}×${p.height}`, p.mobile_width ? `${p.mobile_width}×${p.mobile_height}` : null].filter(Boolean).join(" / ");
}

export function CampaignsPanel({ ctx }: { ctx: OrgContext }) {
  const supabase = getSupabase()!;
  const [placements, setPlacements] = useState<Placement[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [localities, setLocalities] = useState<Option[]>([]);
  const [rows, setRows] = useState<Campaign[] | null>(null);
  const spaces = useAdvertSpaces(true);
  const [own, setOwn] = useState(false);
  const c = ctx.t.business.campaigns;
  const canManage = ctx.role !== "editor";
  const suspended = ctx.org.directory_status === "suspended";
  // One advert is made at a time: a new form shows once the last one has finished or been cleared away.
  const busyWithOne = (rows ?? []).some((r) => r.automatic && r.status !== "ended");

  const load = useCallback(async () => {
    const { data } = await supabase.from("advertising_campaigns")
      .select("id, name, placement_code, status, starts_at, ends_at, moderation_note, booked_by_admin, automatic, any_space, ready_at, waiting_since, origin, ads:advertisements(id, image_path, width, height, alt_text, destination_url)")
      .eq("organisation_id", ctx.org.id).order("created_at", { ascending: false });
    setRows((data ?? []) as Campaign[]);
  }, [supabase, ctx.org.id]);

  useEffect(() => {
    void load();
    void supabase.from("placements").select("code, name_en, name_cy, width, height, mobile_width, mobile_height").eq("active", true).order("code")
      .then(({ data }) => setPlacements((data ?? []) as Placement[]));
    void loadBusinessOptions(supabase).then((o) => {
      setCategories(o.categories);
      setLocalities(o.localities);
    });
  }, [supabase, load]);

  if (!rows) return <p className="text-slate-600">{ctx.t.admin.common.loading}</p>;

  return (
    <div className="space-y-5">
      <p className="text-slate-700">{c.intro}</p>
      {own && !has(ctx.ent, "banner_placements") && <Notice tone="info">{c.needPlan}</Notice>}
      {canManage && !suspended && !busyWithOne && spaces && <AdvertMaker ctx={ctx} spaces={spaces} onSent={load} />}
      {canManage && !own && <button type="button" className={buttonSecondary} onClick={() => setOwn(true)}>{ctx.t.adverts.own}</button>}
      {canManage && own && (
        <NewCampaign ctx={ctx} placements={placements} categories={categories} localities={localities} onCreated={load} />
      )}
      {rows.length === 0 ? (
        <p className="rounded-xl bg-white p-5 shadow-sm">{c.none}</p>
      ) : (
        <ul className="space-y-4">
          {rows.map((r) => (
            <CampaignItem key={r.id} ctx={ctx} campaign={r} placement={placements.find((p) => p.code === r.placement_code)}
              canManage={canManage} onChange={load} />
          ))}
        </ul>
      )}
    </div>
  );
}

function NewCampaign({ ctx, placements, categories, localities, onCreated }: {
  ctx: OrgContext; placements: Placement[]; categories: CategoryOption[]; localities: Option[]; onCreated: () => Promise<void>;
}) {
  const supabase = getSupabase()!;
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [placement, setPlacement] = useState("");
  const [starts, setStarts] = useState("");
  const [ends, setEnds] = useState("");
  const [category, setCategory] = useState("");
  const [locality, setLocality] = useState("");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const c = ctx.t.business.campaigns;

  if (!open) return <button type="button" className={buttonPrimary} onClick={() => setOpen(true)}>{c.create}</button>;

  return (
    <form
      className="grid gap-3 rounded-xl bg-white p-5 shadow-sm sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const s = isoFromLocal(starts);
        const en = isoFromLocal(ends);
        if (name.trim().length < 3) return setStatus({ ok: false, text: c.errors.name });
        if (!s || !en || en <= s || new Date(en).getTime() - new Date(s).getTime() > 366 * 86400000) {
          return setStatus({ ok: false, text: c.errors.dates });
        }
        const { error } = await supabase.from("advertising_campaigns").insert({
          organisation_id: ctx.org.id, name: name.trim(), placement_code: placement, starts_at: s, ends_at: en,
          target_category_id: category || null, target_locality_id: locality || null,
        });
        if (error) return setStatus({ ok: false, text: errorText(error) });
        setStatus({ ok: true, text: c.created });
        setName("");
        setOpen(false);
        await onCreated();
      }}
    >
      <label className={fieldLabel}>{c.name}<input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className={inputClass} /></label>
      <label className={fieldLabel}>
        {c.placement}
        <select value={placement} onChange={(e) => setPlacement(e.target.value)} required className={inputClass}>
          <option value="" />
          {byName(placements, ctx.locale).map((p) => <option key={p.code} value={p.code}>{localName(p, ctx.locale)} ({sizesLabel(p)})</option>)}
        </select>
      </label>
      <label className={fieldLabel}>{c.starts}<input type="datetime-local" value={starts} onChange={(e) => setStarts(e.target.value)} required className={inputClass} /></label>
      <label className={fieldLabel}>{c.ends}<input type="datetime-local" value={ends} min={starts || undefined} onChange={(e) => setEnds(e.target.value)} required className={inputClass} /></label>
      <label className={fieldLabel}>
        {c.targetCategory}
        <CategorySelect t={ctx.t} locale={ctx.locale} categories={categories} value={category} onChange={setCategory} emptyLabel={c.anyTarget} />
      </label>
      <label className={fieldLabel}>
        {c.targetLocality}
        <select value={locality} onChange={(e) => setLocality(e.target.value)} className={inputClass}>
          <option value="">{c.anyTarget}</option>
          {byName(localities, ctx.locale).map((l) => <option key={l.id} value={l.id}>{localName(l, ctx.locale)}</option>)}
        </select>
      </label>
      <div className="flex gap-2 sm:col-span-2">
        <button type="submit" className={buttonPrimary} disabled={!placement}>{c.save}</button>
        <button type="button" className={buttonSecondary} onClick={() => setOpen(false)}>{ctx.t.admin.common.cancel}</button>
      </div>
      {status && <p role={status.ok ? "status" : "alert"} className={`text-sm sm:col-span-2 ${status.ok ? "text-teal-700" : "text-alert-700"}`}>{status.text}</p>}
    </form>
  );
}

function CampaignItem({ ctx, campaign, placement, canManage, onChange }: {
  ctx: OrgContext; campaign: Campaign; placement: Placement | undefined; canManage: boolean; onChange: () => Promise<void>;
}) {
  const supabase = getSupabase()!;
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const c = ctx.t.business.campaigns;
  const actions = canManage ? campaignActions(campaign.status) : [];
  const editable = actions.includes("submit");
  const a = ctx.t.adverts;
  const state = advertState(campaign) as keyof typeof a.states;
  const canTakeDown = canManage && !campaign.booked_by_admin && (["pending_review", "approved", "paused"].includes(campaign.status) || state === "ready");

  async function run(op: PromiseLike<{ error: unknown }>, ok?: string) {
    setError(null);
    setNotice(null);
    const { error: err } = await op;
    if (err) setError(errorText(err));
    else if (ok) setNotice(ok);
    await onChange();
  }

  return (
    <li className="rounded-xl bg-white p-5 shadow-sm" data-advert-state={state}>
      <div className="flex flex-wrap items-center gap-2">
        {campaign.origin === "demo" && <DemoBadge t={ctx.t} />}
        <h3 className="text-lg font-bold text-sea-900">{campaign.name}</h3>
        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-slate-700">{a.states[state]}</span>
      </div>
      <p className="mt-1 text-sm text-slate-600">
        {campaign.any_space && state !== "running" ? a.anySpace : placement ? localName(placement, ctx.locale) : campaign.placement_code}
        {" · "}
        {campaign.automatic ? a.whileRunning : `${formatDate(campaign.starts_at, ctx.locale)} – ${formatDate(campaign.ends_at, ctx.locale)}`}
      </p>
      {(state === "waiting" || state === "ready") && <p className="mt-2 text-sm text-slate-700">{a.waitingNote}</p>}
      {campaign.moderation_note && <p className="mt-2 text-sm text-amber-900">{format(c.moderationNote, { note: campaign.moderation_note })}</p>}

      <h4 className="mt-4 font-semibold text-sea-900">{c.creatives}</h4>
      <ul className="mt-2 flex flex-wrap gap-4">
        {campaign.ads.map((ad) => (
          <li key={ad.id} className="space-y-1">
            {/* eslint-disable-next-line @next/next/no-img-element -- advert creative */}
            <img src={creativeSrc(ad.image_path, (p) => creativeStorageUrl(supabase, p))} alt={ad.alt_text} width={ad.width} height={ad.height}
              className="h-auto max-w-full rounded ring-1 ring-slate-200" style={{ maxHeight: 120, width: "auto" }} />
            <p className="text-xs text-slate-600">{ad.width}×{ad.height} · {ad.destination_url}</p>
            {editable && !campaign.automatic && (
              <button type="button" className={buttonSecondary} onClick={async () => {
                await run(supabase.from("advertisements").delete().eq("id", ad.id));
                if (!ad.image_path.startsWith("demo:")) await supabase.storage.from(AD_CREATIVES_BUCKET).remove([ad.image_path]);
              }}>{c.delete}</button>
            )}
          </li>
        ))}
      </ul>
      {editable && !campaign.automatic && placement && <CreativeForm ctx={ctx} campaign={campaign} placement={placement} onDone={onChange} onError={setError} />}

      <div className="mt-4 flex flex-wrap gap-2">
        {actions.includes("submit") && state !== "ready" && (
          <button type="button" className={buttonPrimary} onClick={() => void run(supabase.rpc("campaign_submit", { p_campaign: campaign.id }), campaign.automatic ? undefined : c.submitted)}>
            {c.submit}
          </button>
        )}
        {actions.includes("delete") && (
          <button type="button" className={buttonSecondary} onClick={async () => {
            await run(supabase.from("advertising_campaigns").delete().eq("id", campaign.id));
            const files = campaign.ads.map((ad) => ad.image_path).filter((path) => !path.startsWith("demo:"));
            if (files.length) await supabase.storage.from(AD_CREATIVES_BUCKET).remove(files);
          }}>
            {c.delete}
          </button>
        )}
        {canTakeDown && (
          <button type="button" className={buttonSecondary} onClick={() => void run(supabase.rpc("campaign_withdraw", { p_campaign: campaign.id }), a.takenDown)}>
            {a.takeDown}
          </button>
        )}
      </div>
      {canTakeDown && <p className="mt-2 text-xs text-slate-600">{a.takeDownNote}</p>}
      {error && <p role="alert" className="mt-2 text-sm text-alert-700">{error}</p>}
      {notice && <p role="status" className="mt-2 text-sm text-teal-700">{notice}</p>}

      {["approved", "paused", "ended"].includes(campaign.status) && (
        has(ctx.ent, "campaign_analytics") ? <Stats ctx={ctx} campaignId={campaign.id} /> : <p className="mt-3 text-sm text-slate-600">{c.statsLocked}</p>
      )}
    </li>
  );
}

function CreativeForm({ ctx, campaign, placement, onDone, onError }: {
  ctx: OrgContext; campaign: Campaign; placement: Placement; onDone: () => Promise<void>; onError: (m: string | null) => void;
}) {
  const supabase = getSupabase()!;
  const [file, setFile] = useState<File | null>(null);
  const [alt, setAlt] = useState("");
  const [url, setUrl] = useState("https://");
  const [busy, setBusy] = useState(false);
  const c = ctx.t.business.campaigns;

  return (
    <form
      className="mt-3 grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-3"
      onSubmit={async (e) => {
        e.preventDefault();
        onError(null);
        if (!file) return;
        const problem = creativeProblem(file);
        if (problem) return onError(problem === "type" ? c.errors.uploadType : c.errors.uploadSize);
        if (alt.trim().length < 3) return onError(c.errors.altText);
        if (!/^https:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(:[0-9]+)?(\/[^\s"<>]*)?$/.test(url.trim())) return onError(c.errors.destination);
        const bitmap = await createImageBitmap(file);
        const { width, height } = bitmap;
        bitmap.close();
        if (!creativeFits(placement, width, height)) {
          return onError(format(c.sizeMismatch, { actual: `${width}×${height}`, sizes: sizesLabel(placement) }));
        }
        setBusy(true);
        const path = `${ctx.org.id}/${campaign.id}-${crypto.randomUUID()}.${imageExtension(file.type)}`;
        const stored = await supabase.storage.from(AD_CREATIVES_BUCKET).upload(path, file, { contentType: file.type, upsert: false });
        if (stored.error) {
          setBusy(false);
          return onError(ctx.t.business.editor.errors.uploadFailed);
        }
        const { error } = await supabase.from("advertisements").insert({
          campaign_id: campaign.id, image_path: path, width, height, alt_text: alt.trim(), destination_url: url.trim(),
        });
        if (error) {
          await supabase.storage.from(AD_CREATIVES_BUCKET).remove([path]);
          onError(errorText(error));
        } else {
          setFile(null);
          setAlt("");
        }
        setBusy(false);
        await onDone();
      }}
    >
      <label className={fieldLabel}>
        {c.addCreative}
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="mt-1 block text-sm" aria-describedby={`hint-${campaign.id}`} />
        <span id={`hint-${campaign.id}`} className="mt-0.5 block text-xs font-normal text-slate-500">{format(c.creativeHint, { sizes: sizesLabel(placement) })}</span>
      </label>
      <label className={fieldLabel}>{c.altText}<input value={alt} onChange={(e) => setAlt(e.target.value)} maxLength={200} className={inputClass} /></label>
      <label className={fieldLabel}>
        {c.destination}
        <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} maxLength={500} className={inputClass} />
      </label>
      <div className="sm:col-span-3"><button type="submit" className={buttonSecondary} disabled={!file || busy}>{c.addCreative}</button></div>
    </form>
  );
}

function Stats({ ctx, campaignId }: { ctx: OrgContext; campaignId: string }) {
  const supabase = getSupabase()!;
  const [stats, setStats] = useState<{ impressions: number; clicks: number; ctr: number | null; bot_events: number } | null>(null);
  const c = ctx.t.business.campaigns;
  useEffect(() => {
    void supabase.rpc("campaign_stats", { p_campaign: campaignId }).then(({ data }) => {
      const row = Array.isArray(data) ? data[0] : data;
      if (row) setStats({ impressions: Number(row.impressions), clicks: Number(row.clicks), ctr: row.ctr === null ? null : Number(row.ctr), bot_events: Number(row.bot_events) });
    });
  }, [supabase, campaignId]);
  if (!stats) return null;
  const nf = new Intl.NumberFormat(ctx.locale === "cy" ? ["cy-GB", "en-GB"] : "en-GB");
  const tiles: [string, string][] = [
    [c.impressions, nf.format(stats.impressions)],
    [c.clicks, nf.format(stats.clicks)],
    [c.ctr, stats.ctr === null ? "—" : `${nf.format(stats.ctr)}%`],
    [c.botEvents, nf.format(stats.bot_events)],
  ];
  return (
    <div className="mt-4">
      <h4 className="font-semibold text-sea-900">{c.stats}</h4>
      <dl className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {tiles.map(([label, value]) => (
          <div key={label} className="rounded-lg bg-sand-100 p-3">
            <dt className="text-xs text-slate-600">{label}</dt>
            <dd className="text-xl font-bold text-sea-900">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-1 text-xs text-slate-500">{c.statsNote}</p>
    </div>
  );
}

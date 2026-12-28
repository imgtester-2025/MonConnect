"use client";

import { useCallback, useEffect, useState } from "react";
import { HistoryEntriesAdmin, HistoryLinksAdmin } from "@/components/admin/history";
import { HelpLinesAdmin, HelpPlacesAdmin } from "@/components/admin/local-help";
import { useAdmin } from "@/components/admin/admin-shell";
import { AdminTools } from "@/components/admin/admin-tools";
import { WelshResourcesAdmin } from "@/components/admin/welsh";
import { buttonPrimary, buttonSecondary, card, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { formatDay, localName, type Named } from "@/components/marketplace/shared";
import { errorText } from "@/lib/admin/access";
import { format } from "@/lib/i18n";
import { byName } from "@/lib/sort";

interface Ward extends Named {
  id: string;
  seats: number;
}
interface Councillor {
  id: string;
  ward_id: string;
  name: string;
  party: string | null;
  email: string | null;
  telephone: string | null;
  profile_url: string | null;
  checked_at: string;
}
interface CommunityRow extends Named {
  id: string;
  council_website: string | null;
  council_email: string | null;
  council_telephone: string | null;
  council_checked_at: string | null;
}

const today = () => new Date().toISOString().slice(0, 10);

/** Administrator tools for the Communities pages. Row-level security limits every write to administrators. */
export function AdminCommunities() {
  const { t } = useAdmin();
  return (
    <>
      <p className="mb-3 max-w-prose text-sm text-slate-600">{t.admin.communities.intro}</p>
      <AdminTools section="communities" panels={{
        services: <ImportServices />, helplines: <HelpLinesAdmin />, advice: <HelpPlacesAdmin />, stories: <HistoryEntriesAdmin />,
        links: <HistoryLinksAdmin />, welsh: <WelshResourcesAdmin />, councillors: <Councillors />, councils: <CouncilContacts />,
      }} />
    </>
  );
}

function ImportServices() {
  const { supabase, t } = useAdmin();
  const a = t.admin.communities;
  const feedback = useFeedback(t);
  const [busy, setBusy] = useState(false);
  const [lines, setLines] = useState<string[]>([]);
  const [count, setCount] = useState<number | null>(null);

  const loadCount = useCallback(async () => {
    const { count: n } = await supabase.from("community_services").select("id", { count: "exact", head: true }).eq("active", true);
    setCount(n ?? 0);
  }, [supabase]);
  useEffect(() => {
    void loadCount();
  }, [loadCount]);

  return (
    <section className={card}>
      <h2 className="text-lg font-bold text-sea-900">{a.importTitle}</h2>
      <p className="mt-1 text-sm text-slate-700">{a.importIntro}</p>
      {count !== null && <p className="mt-2 text-sm text-slate-600">{format(a.counts, { count })}</p>}
      <button
        type="button"
        className={`${buttonPrimary} mt-3`}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          feedback.clear();
          setLines([]);
          const { data, error } = await supabase.functions.invoke("import-community-data", { body: {} });
          setBusy(false);
          if (error) {
            const status = (error as { context?: { status?: number } }).context?.status;
            return feedback.fail(status === 404 || status === undefined ? a.importUnavailable : errorText(error));
          }
          const results = data as Record<keyof typeof a.sources, { ok: boolean; added?: number; updated?: number; retired?: number; error?: string }>;
          setLines(Object.entries(results).map(([key, r]) => {
            const source = a.sources[key as keyof typeof a.sources] ?? key;
            return r.ok
              ? format(a.importResult, { source, added: r.added ?? 0, updated: r.updated ?? 0, retired: r.retired ?? 0 })
              : format(a.importFailed, { source, error: r.error ?? "" });
          }));
          await loadCount();
        }}
      >
        {busy ? a.importing : a.import}
      </button>
      {lines.length > 0 && <ul role="status" className="mt-3 list-disc pl-5 text-sm text-slate-700">{lines.map((l) => <li key={l}>{l}</li>)}</ul>}
      {feedback.node}
    </section>
  );
}

function Councillors() {
  const { supabase, t, locale } = useAdmin();
  const a = t.admin.communities;
  const feedback = useFeedback(t);
  const [wards, setWards] = useState<Ward[]>([]);
  const [rows, setRows] = useState<Councillor[]>([]);
  const empty = { ward_id: "", name: "", party: "", email: "", telephone: "", profile_url: "", checked_at: today() };
  const [form, setForm] = useState(empty);

  const load = useCallback(async () => {
    const [w, k] = await Promise.all([
      supabase.from("county_wards").select("id, name_en, name_cy, seats").order("name_en"),
      supabase.from("councillors").select("id, ward_id, name, party, email, telephone, profile_url, checked_at").eq("active", true).order("name"),
    ]);
    setWards((w.data ?? []) as Ward[]);
    setRows((k.data ?? []) as Councillor[]);
  }, [supabase]);
  useEffect(() => {
    void load();
  }, [load]);

  const field = (key: keyof typeof empty) => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [key]: e.target.value }),
  });

  return (
    <section className={card}>
      <h2 className="text-lg font-bold text-sea-900">{a.councillorsTitle}</h2>
      <p className="mt-1 text-sm text-slate-700">{a.councillorsIntro}</p>
      <form
        className="mt-3 grid gap-3 sm:grid-cols-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const { error } = await supabase.from("councillors").insert({
            ward_id: form.ward_id, name: form.name.trim(), party: form.party.trim() || null, email: form.email.trim() || null,
            telephone: form.telephone.trim() || null, profile_url: form.profile_url.trim() || null, checked_at: form.checked_at,
          });
          if (error) return feedback.fail(error);
          feedback.ok(a.added);
          setForm({ ...empty, ward_id: form.ward_id });
          await load();
        }}
      >
        <label className="text-sm font-medium">
          {a.ward}
          <select {...field("ward_id")} className={inputClass} required>
            <option value="" />
            {byName(wards, locale).map((w) => <option key={w.id} value={w.id}>{localName(w, locale)}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">{a.name}<input {...field("name")} maxLength={120} className={inputClass} required /></label>
        <label className="text-sm font-medium">{a.party}<input {...field("party")} maxLength={80} className={inputClass} /></label>
        <label className="text-sm font-medium">{a.email}<input {...field("email")} type="email" maxLength={200} className={inputClass} /></label>
        <label className="text-sm font-medium">{a.telephone}<input {...field("telephone")} inputMode="tel" maxLength={40} className={inputClass} /></label>
        <label className="text-sm font-medium">{a.profile}<input {...field("profile_url")} type="url" placeholder="https://" maxLength={300} className={inputClass} /></label>
        <label className="text-sm font-medium">{a.checkedOn}<input {...field("checked_at")} type="date" max={today()} className={inputClass} required /></label>
        <div className="sm:col-span-3"><button type="submit" className={buttonPrimary} disabled={!form.ward_id || form.name.trim().length < 3}>{a.addCouncillor}</button></div>
      </form>
      {feedback.node}
      <ul className="mt-4 divide-y divide-slate-200">
        {wards.map((w) => {
          const members = rows.filter((r) => r.ward_id === w.id);
          return (
            <li key={w.id} className="py-3">
              <p className="font-semibold text-sea-900">
                {localName(w, locale)} <span className="text-sm font-normal text-slate-600">· {format(a.seatsFilled, { filled: members.length, seats: w.seats })}</span>
              </p>
              <ul className="mt-1 space-y-1">
                {members.map((k) => (
                  <li key={k.id} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium">{k.name}</span>
                    {k.party && <span className="text-slate-600">({k.party})</span>}
                    <span className="text-xs text-slate-500">{formatDay(k.checked_at, locale)}</span>
                    <button type="button" className={buttonSecondary} onClick={async () => {
                      const { error } = await supabase.from("councillors").update({ checked_at: today() }).eq("id", k.id);
                      if (error) return feedback.fail(error);
                      feedback.ok(t.admin.communities.saved);
                      await load();
                    }}>{a.markChecked}</button>
                    <button type="button" className={buttonSecondary} onClick={async () => {
                      const { error } = await supabase.from("councillors").update({ active: false }).eq("id", k.id);
                      if (error) return feedback.fail(error);
                      feedback.ok(a.removed);
                      await load();
                    }}>{a.remove}</button>
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function CouncilContacts() {
  const { supabase, t, locale } = useAdmin();
  const a = t.admin.communities;
  const feedback = useFeedback(t);
  const [list, setList] = useState<CommunityRow[]>([]);
  const [selected, setSelected] = useState<CommunityRow | null>(null);

  useEffect(() => {
    void (async () => {
      const { data } = await supabase.from("communities")
        .select("id, name_en, name_cy, council_website, council_email, council_telephone, council_checked_at").order("name_en");
      setList((data ?? []) as CommunityRow[]);
    })();
  }, [supabase]);

  return (
    <section className={card}>
      <h2 className="text-lg font-bold text-sea-900">{a.councilTitle}</h2>
      <label className="mt-3 block max-w-sm text-sm font-medium">
        {a.community}
        <select className={inputClass} value={selected?.id ?? ""} onChange={(e) => setSelected(list.find((c) => c.id === e.target.value) ?? null)}>
          <option value="">{a.chooseCommunity}</option>
          {byName(list, locale).map((c) => <option key={c.id} value={c.id}>{localName(c, locale)}</option>)}
        </select>
      </label>
      {selected && (
        <form
          className="mt-3 grid gap-3 sm:grid-cols-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const values = {
              council_website: selected.council_website?.trim() || null,
              council_email: selected.council_email?.trim() || null,
              council_telephone: selected.council_telephone?.trim() || null,
              council_checked_at: selected.council_checked_at || today(),
            };
            const { error } = await supabase.from("communities").update(values).eq("id", selected.id);
            if (error) return feedback.fail(error);
            setList(list.map((c) => (c.id === selected.id ? { ...selected, ...values } : c)));
            feedback.ok(a.saved);
          }}
        >
          <label className="text-sm font-medium">{a.website}
            <input value={selected.council_website ?? ""} onChange={(e) => setSelected({ ...selected, council_website: e.target.value })} type="url" placeholder="https://" className={inputClass} />
          </label>
          <label className="text-sm font-medium">{a.email}
            <input value={selected.council_email ?? ""} onChange={(e) => setSelected({ ...selected, council_email: e.target.value })} type="email" className={inputClass} />
          </label>
          <label className="text-sm font-medium">{a.telephone}
            <input value={selected.council_telephone ?? ""} onChange={(e) => setSelected({ ...selected, council_telephone: e.target.value })} inputMode="tel" maxLength={40} className={inputClass} />
          </label>
          <label className="text-sm font-medium">{a.checkedOn}
            <input value={selected.council_checked_at ?? today()} onChange={(e) => setSelected({ ...selected, council_checked_at: e.target.value })} type="date" max={today()} className={inputClass} />
          </label>
          <div className="sm:col-span-2"><button type="submit" className={buttonPrimary}>{a.save}</button></div>
        </form>
      )}
      {feedback.node}
    </section>
  );
}

"use client";

import { AdminTools } from "@/components/admin/admin-tools";
import { MessageMember } from "@/components/admin/messages";
import { useCallback, useEffect, useState, useRef } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonPrimary, buttonSecondary, card, formatDate, ReasonField, useFeedback } from "@/components/admin/ui";
import { DeleteMember } from "@/components/admin/delete-member";
import { DecideSignup, Signups, type SignupHold } from "@/components/admin/signups";
import { Welcome } from "@/components/admin/welcome";
import { inputClass } from "@/components/auth/field";
import { futureIsoOrNull, isValidReason, settableStatuses } from "@/lib/admin/access";
import { roles as allRoles, type MemberStatus, type Role } from "@/lib/auth/permissions";
import { format } from "@/lib/i18n";
import type { BotCategory } from "@/lib/moderation";

interface MemberRow {
  id: string;
  display_name: string;
  email: string | null;
  locality: string | null;
  roles: Role[];
  status: MemberStatus;
  /** Set while the account is waiting for approval, or was turned down. */
  signup: SignupHold | null;
  signup_reason: string | null;
  status_reason: string | null;
  status_expires_at: string | null;
  created_at: string;
  origin: "genuine" | "demo";
  total_count: number;
}

const PAGE = 25;

export function AdminMembers() {
  return <AdminTools section="members" panels={{ all: <AllMembers />, waiting: <Signups />, welcome: <Welcome /> }} />;
}

function AllMembers() {
  const { supabase, t, locale, roles, userId, isAdmin } = useAdmin();
  const m = t.admin.members;
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<MemberRow[] | null>(null);
  const [selected, setSelected] = useState<MemberRow | null>(null);
  const feedback = useFeedback(t);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_search_members", { p_query: submitted, p_limit: PAGE, p_offset: page * PAGE });
    if (error) return feedback.fail(error);
    setRows(data as MemberRow[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, submitted, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const total = rows?.[0]?.total_count ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <div>
        <form
          role="search"
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(0);
            setSubmitted(query);
          }}
        >
          <label htmlFor="member-search" className="sr-only">{t.admin.common.search}</label>
          <input id="member-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={m.searchPlaceholder} className={inputClass + " mt-0"} />
          <button type="submit" className={buttonPrimary}>{t.admin.common.search}</button>
        </form>
        {feedback.node}
        <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="admin-rows min-w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th scope="col" className="px-3 py-2">{m.name}</th>
                {isAdmin && <th scope="col" className="px-3 py-2">{m.email}</th>}
                <th scope="col" className="px-3 py-2">{m.locality}</th>
                <th scope="col" className="px-3 py-2">{m.roles}</th>
                <th scope="col" className="px-3 py-2">{m.status}</th>
                <th scope="col" className="px-3 py-2">{m.joined}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows?.map((r) => (
                <tr key={r.id} className={selected?.id === r.id ? "bg-teal-100/50" : undefined}>
                  <td className="px-3 py-2">
                    <button type="button" className="font-semibold text-teal-700 underline max-sm:min-h-11 max-sm:text-base" onClick={() => setSelected(r)}>
                      {r.display_name}
                    </button>
                    {r.origin === "demo" && (
                      <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-bold uppercase text-amber-900">{t.admin.demo.badge}</span>
                    )}
                  </td>
                  {isAdmin && <td data-label={m.email} className="px-3 py-2">{r.email}</td>}
                  <td data-label={m.locality} className="px-3 py-2">{r.locality}</td>
                  <td data-label={m.roles} className="px-3 py-2">{r.roles.map((role) => m.roleNames[role]).join(", ")}</td>
                  <td data-label={m.status} className="px-3 py-2">{r.signup && r.status !== "banned" ? m.signup.states[r.signup] : m.statuses[r.status]}</td>
                  <td data-label={m.joined} className="px-3 py-2 whitespace-nowrap">{formatDate(r.created_at, locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows && rows.length === 0 && <p className="p-4 text-slate-600">{m.noResults}</p>}
          {!rows && <p className="p-4 text-slate-600">{t.admin.common.loading}</p>}
        </div>
        <div className="mt-3 flex items-center gap-3 text-sm">
          <button type="button" className={buttonSecondary} disabled={page === 0} onClick={() => setPage((p) => p - 1)}>{t.admin.common.previous}</button>
          <span>{format(t.admin.common.pageOf, { page: page + 1, pages })}</span>
          <button type="button" className={buttonSecondary} disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>{t.admin.common.next}</button>
        </div>
      </div>

      {selected && (
        <MemberPanel
          key={selected.id}
          member={selected}
          canSetStatuses={settableStatuses(roles)}
          isSelf={selected.id === userId}
          onChanged={() => {
            setSelected(null);
            void load();
          }}
          onDeleted={() => {
            feedback.ok(format(m.remove.done, { name: selected.display_name }));
            setSelected(null);
            void load();
            // On a phone the panel was below the list, so go back up to where it says it's done.
            document.getElementById("member-search")?.scrollIntoView({ block: "center" });
          }}
        />
      )}
    </div>
  );
}

function MemberPanel({
  member,
  canSetStatuses,
  isSelf,
  onChanged,
  onDeleted,
}: {
  member: MemberRow;
  canSetStatuses: MemberStatus[];
  isSelf: boolean;
  onChanged: () => void;
  onDeleted: () => void;
}) {
  const { supabase, t, isAdmin, locale } = useAdmin();
  const m = t.admin.members;
  const [status, setStatus] = useState<MemberStatus>(member.status);
  const [reason, setReason] = useState("");
  const [expires, setExpires] = useState("");
  const [roleReason, setRoleReason] = useState("");
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback(t);
  const held = member.status === "banned" ? null : member.signup;
  const reasonShown = held ? member.signup_reason : member.status_reason;
  const panel = useRef<HTMLElement>(null);

  // On a phone the panel is under the list, so go to it.
  useEffect(() => {
    if (!window.matchMedia("(min-width: 64rem)").matches) panel.current?.scrollIntoView({ block: "start" });
  }, []);

  async function saveStatus(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    const { error } = await supabase.rpc("moderation_set_member_status", {
      p_user: member.id,
      p_status: status,
      p_reason: reason,
      p_expires_at: futureIsoOrNull(expires),
    });
    setBusy(false);
    if (error) return feedback.fail(error);
    feedback.ok(m.statusUpdated);
    onChanged();
  }

  async function changeRole(role: Role, grant: boolean) {
    setBusy(true);
    const { error } = await supabase.rpc("admin_set_role", { p_user: member.id, p_role: role, p_grant: grant, p_reason: roleReason });
    setBusy(false);
    if (error) return feedback.fail(error);
    feedback.ok(m.roleUpdated);
    onChanged();
  }

  return (
    <aside ref={panel} className={card + " h-fit scroll-mt-16 space-y-5"} aria-label={member.display_name}>
      <div>
        <h2 className="text-lg font-bold text-sea-900">{member.display_name}</h2>
        <p className="text-sm text-slate-600">
          {held ? m.signup.states[held] : m.statuses[member.status]}{reasonShown ? `: ${reasonShown}` : ""}
        </p>
        {member.status_expires_at && (
          <p className="text-sm text-slate-600">{t.admin.common.expires}: {formatDate(member.status_expires_at, locale)}</p>
        )}
      </div>

      {!isSelf && held && <DecideSignup member={member} state={held} onDecided={onChanged} />}

      {!isSelf && <MessageMember key={member.id} memberId={member.id} />}

      <MemberStrikes memberId={member.id} canRemove={isAdmin && !isSelf} onRemoved={onChanged} />

      {!isSelf && !held && (
        <form onSubmit={saveStatus} className="space-y-3">
          <h3 className="font-semibold">{m.changeStatus}</h3>
          <label className="block">
            <span className="text-sm font-medium">{m.newStatus}</span>
            <select value={status} onChange={(e) => setStatus(e.target.value as MemberStatus)} className={inputClass}>
              {canSetStatuses.map((s) => <option key={s} value={s}>{m.statuses[s]}</option>)}
            </select>
          </label>
          {(status === "approval_required" || status === "suspended") && (
            <label className="block">
              <span className="text-sm font-medium">{t.admin.common.expires}</span>
              <input type="datetime-local" value={expires} onChange={(e) => setExpires(e.target.value)} className={inputClass} />
            </label>
          )}
          <ReasonField t={t} id="status-reason" value={reason} onChange={setReason} />
          <button type="submit" className={buttonPrimary} disabled={busy || !isValidReason(reason) || status === member.status}>
            {t.admin.common.save}
          </button>
        </form>
      )}

      {isAdmin && (
        <div className="space-y-3">
          <h3 className="font-semibold">{m.manageRoles}</h3>
          <ReasonField t={t} id="role-reason" value={roleReason} onChange={setRoleReason} />
          <ul className="space-y-2">
            {allRoles
              .filter((r) => r !== "member")
              .map((role) => {
                const has = member.roles.includes(role);
                return (
                  <li key={role} className="flex items-center justify-between gap-2">
                    <span>{m.roleNames[role]}</span>
                    <button
                      type="button"
                      className={has ? buttonSecondary : buttonPrimary}
                      disabled={busy || !isValidReason(roleReason) || (isSelf && role === "admin" && has)}
                      onClick={() => changeRole(role, !has)}
                    >
                      {has ? m.revoke : m.grant}
                    </button>
                  </li>
                );
              })}
          </ul>
        </div>
      )}
      {isAdmin && !isSelf && <DeleteMember member={member} onDeleted={onDeleted} />}
      {feedback.node}
    </aside>
  );
}

interface StrikeRow {
  id: string;
  category: BotCategory;
  title: string;
  created_at: string;
  expires_at: string | null;
  removed_at: string | null;
  removed_reason: string | null;
  active: boolean;
}

/** A member's strikes. Removing one also lifts what it caused, unless a person set that. */
function MemberStrikes({ memberId, canRemove, onRemoved }: { memberId: string; canRemove: boolean; onRemoved: () => void }) {
  const { supabase, t, locale } = useAdmin();
  const s = t.moderation.strikes;
  const [rows, setRows] = useState<StrikeRow[] | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback(t);

  useEffect(() => {
    void supabase.rpc("admin_member_strikes", { p_user: memberId }).then(({ data }) => setRows((data ?? []) as StrikeRow[]));
  }, [supabase, memberId]);

  async function remove(id: string) {
    setBusy(true);
    const { error } = await supabase.rpc("admin_remove_strike", { p_strike: id, p_reason: reason });
    setBusy(false);
    if (error) return feedback.fail(error);
    feedback.ok(s.removedDone);
    onRemoved();
  }

  if (!rows) return null;
  return (
    <section aria-labelledby="member-strikes" className="space-y-3">
      <h3 id="member-strikes" className="font-semibold">{s.title}</h3>
      {rows.length === 0 && <p className="text-sm text-slate-600">{s.none}</p>}
      {canRemove && rows.some((r) => r.active) && <ReasonField t={t} id="strike-reason" value={reason} onChange={setReason} />}
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.id} className="space-y-1 rounded bg-slate-50 p-2 text-sm">
            <p className="font-medium">{t.moderation.categories[r.category]}: “{r.title}”</p>
            <p className="text-slate-600">
              {formatDate(r.created_at, locale)} · {r.removed_at ? format(s.removed, { reason: r.removed_reason ?? "—" }) : r.active ? s.active : s.ended}
            </p>
            {canRemove && r.active && (
              <button type="button" className={buttonSecondary} disabled={busy || !isValidReason(reason)} onClick={() => void remove(r.id)}>{s.remove}</button>
            )}
          </li>
        ))}
      </ul>
      {feedback.node}
    </section>
  );
}

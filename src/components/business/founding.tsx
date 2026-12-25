"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Notice } from "@/components/auth/field";
import { useInvitation } from "@/components/auth/invitation";
import { FeatureList, type PlanInfo } from "@/components/business/plan";
import { manageHref } from "@/components/business/shared";
import { formatDay, useMemberId } from "@/components/marketplace/shared";
import { useSiteState } from "@/components/site-state";
import { errorText } from "@/lib/admin/access";
import { joinState, monthsText, type FoundingOffer } from "@/lib/business/founding";
import { formatPence, planPrice } from "@/lib/business/model";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { inviteParam } from "@/lib/invitations";
import { invitationOnly, signUpsOpen } from "@/lib/site-state";
import { getSupabase } from "@/lib/supabase/client";

const planName = (x: { name_en: string; name_cy: string }, locale: Locale) => (locale === "cy" ? x.name_cy : x.name_en);
const cta = "inline-block rounded-full bg-sun-400 px-6 py-3 text-lg font-bold text-sea-900 shadow hover:bg-sun-300 disabled:opacity-60";

/** The live offer: undefined while loading, null when it couldn't be read. */
export function useFoundingOffer(): { offer: FoundingOffer | null | undefined; reload: () => Promise<void> } {
  const supabase = getSupabase();
  const [offer, setOffer] = useState<FoundingOffer | null | undefined>(undefined);
  const reload = useCallback(async () => {
    if (!supabase) return setOffer(null);
    const { data, error } = await supabase.rpc("founding_offer");
    setOffer(error ? null : ((data ?? null) as FoundingOffer | null));
  }, [supabase]);
  useEffect(() => void reload(), [reload]);
  return { offer, reload };
}

export function FoundingBadge({ t }: { t: Dictionary }) {
  return <span data-founding-badge className="inline-block rounded bg-sun-300 px-1.5 py-0.5 text-xs font-semibold text-sea-900">{t.founding.badge}</span>;
}

/** An invitation to the founding page. Shows nothing unless places are really available. */
export function FoundingBanner({ locale, t }: { locale: Locale; t: Dictionary }) {
  const { offer } = useFoundingOffer();
  if (!offer?.open) return null;
  const b = t.founding.banner;
  return (
    <section data-founding-banner className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-sea-900 p-6 text-white shadow-sm">
      <div className="max-w-2xl">
        <h2 className="text-2xl">{format(b.title, { places: offer.places, plan: planName(offer, locale), months: monthsText(t, offer.months) })}</h2>
        <p className="mt-1 text-sea-50">{b.body} {!offer.launched && <>{b.fromLaunch} </>}{offer.left === 1 ? b.leftCountOne : format(b.leftCount, { count: offer.left })}</p>
      </div>
      <Link href={href(locale, "founding-business")} className={cta}>{b.cta}</Link>
    </section>
  );
}

interface MyBusiness {
  id: string;
  name: string;
  role: string;
  status: string;
  joined: boolean;
  started: boolean;
  until: string | null;
  months: number;
  plan: { name_en: string; name_cy: string } | null;
}

/** The page to send to businesses: the offer, how it works, and a button for each business the visitor runs. */
export function FoundingPage({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const { offer, reload } = useFoundingOffer();
  const [plan, setPlan] = useState<PlanInfo | null>(null);
  const f = t.founding.page;

  useEffect(() => {
    if (!supabase || !offer) return;
    void supabase.from("subscription_plans")
      .select("code, kind, name_en, name_cy, description_en, description_cy, rank, entitlements:plan_entitlements(feature, limit_value), prices:plan_prices(id, billing_interval, amount_pence, trial_days, stripe_price_id, active)")
      .eq("code", offer.plan).maybeSingle()
      .then(({ data }) => setPlan(data as unknown as PlanInfo | null));
  }, [supabase, offer]);

  if (offer === undefined) return <p className="text-slate-600">{t.admin.common.loading}</p>;
  if (offer === null) return <Notice tone="error">{f.loadError}</Notice>;

  const name = planName(offer, locale);
  const months = monthsText(t, offer.months);
  const monthly = plan ? planPrice(plan.prices, "month") : null;
  const list = "mt-3 list-decimal space-y-2 pl-5 text-lg text-slate-800";

  return (
    <div className="space-y-10">
      {offer.enabled && (
        <section data-founding-offer className="grid items-center gap-6 overflow-hidden rounded-3xl bg-white p-6 shadow-sm sm:p-10 md:grid-cols-[1fr_auto]">
          <div>
            <p className="text-lg text-slate-800">{format(f.firstPlaces, { places: offer.places })}</p>
            <h2 className="mt-3 text-4xl text-sea-900 sm:text-5xl">{format(f.offerLine, { plan: name, months })}</h2>
            {monthly && <p className="mt-2 text-lg text-slate-700">{format(f.thenPrice, { price: formatPence(monthly.amount_pence, locale) })}</p>}
            <p className="mt-2 text-lg font-semibold text-teal-700">{f.noCard}</p>
            {!offer.launched && <p className="mt-3 rounded-xl bg-sun-300/60 p-3 text-lg text-sea-900" data-founding-from-launch>{format(f.fromLaunch, { months })}</p>}
          </div>
          <p className="flex min-w-44 flex-col items-center rounded-3xl bg-sun-300 px-8 py-6 text-center text-sea-900" data-founding-left={offer.left}>
            <span className="font-display text-7xl font-semibold leading-none">{offer.left}</span>
            <span className="mt-1 text-lg font-semibold">{offer.left === 1 ? f.leftOne : f.left}</span>
            <span className="text-sm">{format(f.ofPlaces, { places: offer.places })}</span>
          </p>
        </section>
      )}

      {!offer.enabled ? <Notice tone="info">{f.closed}</Notice>
        : offer.left === 0 && <Notice tone="info">{format(f.full, { places: offer.places })}</Notice>}

      <JoinPanel locale={locale} t={t} offer={offer} onJoined={reload} />

      {offer.enabled && (
        <>
          <div className="grid gap-6 md:grid-cols-2">
            <section className="rounded-2xl bg-white p-6 shadow-sm">
              <h2 className="text-2xl text-sea-900">{f.getTitle}</h2>
              {plan && (
                <>
                  <p className="mt-2 text-slate-700">{locale === "cy" ? plan.description_cy : plan.description_en}</p>
                  <FeatureList ctx={{ t }} plan={plan} />
                </>
              )}
              <p className="text-slate-800">{f.badgeNote}</p>
              {plan && (plan.entitlements.some((e) => e.feature === "banner_placements")
                ? <p className="mt-2 text-slate-800" data-founding-banner-included>{f.bannerIncluded}</p>
                : <p className="mt-2 text-sm text-slate-600">{f.bannersNote}</p>)}
            </section>
            <section className="rounded-2xl bg-white p-6 shadow-sm">
              <h2 className="text-2xl text-sea-900">{f.howTitle}</h2>
              <ol className={list}><li>{f.step1}</li><li>{f.step2}</li><li>{format(offer.launched ? f.step3 : f.step3Launch, { months })}</li></ol>
            </section>
          </div>
          <section className="rounded-2xl bg-white p-6 shadow-sm">
            <h2 className="text-2xl text-sea-900">{format(f.afterTitle, { months })}</h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-lg text-slate-800"><li>{f.after1}</li><li>{format(f.after2, { plan: name })}</li><li>{f.after3}</li></ul>
          </section>
        </>
      )}
      <p className="text-slate-700">{f.fairNote}</p>
      <Link href={href(locale, "advertise")} className="inline-block font-semibold text-teal-700 underline">{f.plansLink}</Link>
    </div>
  );
}

function JoinPanel({ locale, t, offer, onJoined }: { locale: Locale; t: Dictionary; offer: FoundingOffer; onJoined: () => Promise<void> }) {
  const supabase = getSupabase();
  const uid = useMemberId(supabase);
  const site = useSiteState();
  const invitation = useInvitation();
  const [rows, setRows] = useState<MyBusiness[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const f = t.founding.page;

  const load = useCallback(async () => {
    if (!supabase || !uid) return;
    const { data, error: err } = await supabase.from("organisation_members")
      .select("member_role, org:organisations(id, name, directory_status, deleted_at, founding:founding_members(started_at, months, tier:subscription_plans(name_en, name_cy), free:subscriptions(current_period_end)))")
      .eq("user_id", uid);
    if (err) return setError(errorText(err));
    type Row = {
      member_role: string;
      org: { id: string; name: string; directory_status: string; deleted_at: string | null; founding: {
        started_at: string | null; months: number; tier: MyBusiness["plan"]; free: { current_period_end: string | null } | null;
      } | null } | null;
    };
    setRows(((data ?? []) as unknown as Row[]).flatMap(({ member_role, org }) => (!org || org.deleted_at ? [] : [{
      id: org.id, name: org.name, role: member_role, status: org.directory_status, joined: Boolean(org.founding),
      started: Boolean(org.founding?.started_at), until: org.founding?.free?.current_period_end ?? null,
      months: org.founding?.months ?? offer.months, plan: org.founding?.tier ?? null,
    }])));
  }, [supabase, uid, offer.months]);
  useEffect(() => void load(), [load]);

  if (!supabase || uid === undefined) return null;
  const mine = rows ?? [];
  const invited = invitationOnly(site.stage) && invitation.status === "ok";
  // With no places to give, only businesses that already have one see this panel.
  if (!offer.open && !mine.some((r) => r.joined)) return null;

  async function take(id: string) {
    setError(null);
    setBusy(true);
    const { error: err } = await supabase!.rpc("founding_join", { p_org: id });
    setBusy(false);
    if (err) setError(errorText(err));
    await Promise.all([load(), onJoined()]);
  }

  return (
    <section aria-labelledby="join-heading" className="rounded-2xl border-t-8 border-sun-400 bg-white p-6 shadow-sm" data-founding-join>
      <h2 id="join-heading" className="text-2xl text-sea-900">{f.joinTitle}</h2>
      {uid === null ? (
        site.status === "loading" || invitation.status === "loading" ? <p className="mt-2 text-slate-600">{t.admin.common.loading}</p> : (
          <>
            {invited ? invitation.label && <p className="mt-2 text-lg text-slate-800">{format(t.auth.invitation.forBusiness, { name: invitation.label })}</p>
              : !signUpsOpen(site.stage) && (
                <p className="mt-2 text-lg text-slate-800">
                  {!invitationOnly(site.stage) ? f.notOpenYet : invitation.status === "invalid" ? t.auth.invitation.invalid : invitation.status === "error" ? t.auth.genericError : t.auth.invitation.only}
                </p>
              )}
            <div className="mt-4 flex flex-wrap items-center gap-4">
              {invited || signUpsOpen(site.stage)
                ? <Link href={`${href(locale, "account/sign-up")}${invited ? `?${inviteParam}=${invitation.token}` : ""}`} className={cta}>{f.signUp}</Link>
                : <Link href={href(locale, "register-interest")} className={cta}>{t.home.registerInterestCta}</Link>}
              <Link href={href(locale, "account/sign-in")} className="font-semibold text-teal-700 underline">{f.signIn}</Link>
            </div>
          </>
        )
      ) : rows === null ? (
        !error && <p className="mt-2 text-slate-600">{t.admin.common.loading}</p>
      ) : mine.length === 0 ? (
        <>
          <p className="mt-2 text-lg text-slate-800">{f.noBusiness}</p>
          <Link href={`${href(locale, "account/business")}?org=new`} className={`${cta} mt-4`}>{f.addBusiness}</Link>
        </>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100">
          {mine.map((b) => {
            const state = joinState(b);
            if (!offer.open && state !== "joined") return null;
            return (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-3" data-join-state={state}>
                <div>
                  <p className="text-lg font-semibold text-sea-900">{b.name} {state === "joined" && <FoundingBadge t={t} />}</p>
                  {state === "joined" && (
                    <p className="text-slate-700">
                      {!b.started ? format(offer.launched ? f.joinedPending : f.joinedLaunch, { months: monthsText(t, b.months) })
                        : b.until && Date.parse(b.until) > Date.now() ? format(f.joined, { plan: planName(b.plan ?? offer, locale), date: formatDay(b.until, locale) })
                        : t.founding.panel.kept}
                    </p>
                  )}
                  {state === "draft" && <p className="text-slate-700">{f.draft}</p>}
                  {state === "editor" && <p className="text-slate-700">{f.managersOnly}</p>}
                  {state === "suspended" && <p className="text-slate-700">{f.suspended}</p>}
                </div>
                {state === "join" && <button type="button" className={cta} disabled={busy} onClick={() => void take(b.id)}>{f.take}</button>}
                {state === "draft" && <Link href={manageHref(locale, b.id, "details")} className={cta}>{f.finish}</Link>}
                {state === "joined" && <Link href={manageHref(locale, b.id, "content")} className="font-semibold text-teal-700 underline">{f.edit}</Link>}
              </li>
            );
          })}
        </ul>
      )}
      {error && <p role="alert" className="mt-3 rounded-md bg-alert-100 p-3 text-sm text-alert-700">{error}</p>}
    </section>
  );
}

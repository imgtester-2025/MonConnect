"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Notice } from "@/components/auth/field";
import { useSiteState } from "@/components/site-state";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

interface Overview {
  displayName: string;
  roles: string[];
  status: string;
  signup: "waiting" | "declined" | null;
}

export function AccountOverview({ locale, t }: { locale: Locale; t: Dictionary }) {
  const router = useRouter();
  const supabase = getSupabase();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [hasCard, setHasCard] = useState(false);
  const { puffinCard } = useSiteState();
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) {
        router.replace(href(locale, "account/sign-in"));
        return;
      }
      const uid = auth.user.id;
      const [profile, roles, moderation, orders, signup] = await Promise.all([
        supabase.from("profiles").select("display_name").eq("id", uid).single(),
        supabase.from("user_roles").select("role").eq("user_id", uid),
        supabase.from("user_moderation_settings").select("status").eq("user_id", uid).single(),
        supabase.from("pass_orders").select("id").eq("user_id", uid).limit(1),
        supabase.from("signup_approvals").select("state").neq("state", "approved").maybeSingle(),
      ]);
      if (profile.error || roles.error || moderation.error || signup.error) {
        setError(true);
        return;
      }
      setHasCard(Boolean(orders.data?.length));
      setOverview({
        displayName: profile.data.display_name,
        roles: roles.data.map((r) => r.role as string),
        status: moderation.data.status,
        signup: (signup.data?.state as Overview["signup"] | undefined) ?? null,
      });
    })();
  }, [supabase, locale, router]);

  if (!supabase) return <Notice tone="info">{t.auth.notConfigured}</Notice>;
  if (error) return <Notice tone="error">{t.auth.genericError}</Notice>;
  if (!overview) return <p className="mt-6 text-slate-600">…</p>;

  return (
    <div className="mt-6 space-y-4 rounded-lg bg-white p-6 shadow-sm">
      <p className="text-lg">{format(t.auth.signedInAs, { name: overview.displayName })}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
        <dt className="font-medium">{t.account.roles}</dt>
        <dd>{overview.roles.join(", ")}</dd>
        <dt className="font-medium">{t.account.status}</dt>
        <dd>{overview.signup && overview.status !== "banned" ? t.auth.approval.status[overview.signup] : overview.status.replace("_", " ")}</dd>
      </dl>
      <nav aria-label={t.account.title} className="flex flex-wrap gap-2">
        {([["account/listings", t.market.account.listings], ["account/messages", t.market.account.messages], ["account/saved", t.market.account.saved], ["account/business", t.business.account.link], ["account/puffin-card", t.pass.mine.title]] as const)
          // People who already have a card keep the link when the section is switched off.
          .filter(([path]) => path !== "account/puffin-card" || puffinCard || hasCard).map(([path, label]) => (
          <Link key={path} href={href(locale, path)} className="rounded-md border border-slate-300 px-4 py-2 font-semibold hover:bg-slate-50">
            {label}
          </Link>
        ))}
      </nav>
      <p>
        <Link href={`${href(locale, "account/messages")}?box=team&new=1`} className="font-semibold text-teal-700 underline" data-contact-team>
          {t.support.contactLink}
        </Link>
      </p>
      {(overview.roles.includes("admin") || overview.roles.includes("moderator")) && (
        <Link href={href(locale, "admin")} className="mr-3 inline-block rounded-md bg-teal-600 px-4 py-2 font-semibold text-white hover:bg-teal-700">
          {t.admin.title}
        </Link>
      )}
      <button
        type="button"
        className="rounded-md border border-slate-300 px-4 py-2 font-semibold hover:bg-slate-50"
        onClick={async () => {
          await supabase.auth.signOut();
          router.replace(href(locale));
        }}
      >
        {t.nav.signOut}
      </button>
    </div>
  );
}

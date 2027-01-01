"use client";

import { useEffect, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { useSiteState } from "@/components/site-state";
import type { Dictionary, Locale } from "@/lib/i18n";
import { href, withBase } from "@/lib/routes";
import { byName } from "@/lib/sort";
import { getSupabase } from "@/lib/supabase/client";
import { INTEREST_TYPES, TOPICS, type Topic } from "../../../supabase/functions/_shared/interest";

const topicNav: Record<Topic, keyof Dictionary["nav"]> = {
  travel: "travel",
  eat_drink: "eatDrink",
  places: "places",
  events: "whatsOn",
  freebay: "freebay",
  for_sale: "forSale",
  businesses: "businesses",
  updates: "updates",
};

interface Locality { slug: string; name_en: string; name_cy: string }
type Outcome = "sent" | "unavailable" | "rateLimited" | "invalid" | "error";

export function InterestForm({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const i = t.interest;
  const { markets } = useSiteState();
  const [localities, setLocalities] = useState<Locality[]>([]);
  const [consentVersion, setConsentVersion] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  useEffect(() => {
    if (!supabase) return;
    supabase.from("locations").select("slug,name_en,name_cy").neq("kind", "island").order("name_en").then(({ data }) => setLocalities(data ?? []));
    supabase.from("site_settings").select("value").eq("key", "legal.terms_version").maybeSingle()
      .then(({ data }) => setConsentVersion(typeof data?.value === "string" ? data.value : null));
  }, [supabase]);

  if (!supabase) return <Notice tone="info">{i.unavailable}</Notice>;
  if (outcome === "sent") return <Notice tone="info">{i.sent}</Notice>;

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setOutcome(null);
    const { data, error } = await supabase!.functions.invoke("interest", {
      body: {
        email: form.get("email"),
        locality: form.get("locality"),
        topics: form.getAll("topics"),
        interestType: form.get("interestType"),
        locale,
        wantsEarlyAccess: form.get("earlyAccess") === "on",
        marketingConsent: form.get("marketing") === "on",
        acceptPrivacy: form.get("privacy") === "on",
        consentVersion,
        website: form.get("website"),
      },
    });
    setPending(false);
    if (!error && data?.status === "ok") return setOutcome("sent");
    const status = (error as { context?: Response } | null)?.context?.status;
    setOutcome(status === 503 || status === 404 ? "unavailable" : status === 429 ? "rateLimited" : status === 400 ? "invalid" : "error");
  }

  const messages: Record<Exclude<Outcome, "sent">, string> = {
    unavailable: i.unavailable,
    rateLimited: i.rateLimited,
    invalid: i.invalid,
    error: t.auth.genericError,
  };

  return (
    <form onSubmit={onSubmit} className="mt-6 space-y-5">
      <label className="block">
        <span className="font-medium">{i.email}</span>
        <input name="email" type="email" required autoComplete="email" maxLength={254} className={inputClass} />
      </label>
      <label className="block">
        <span className="font-medium">{i.locality}</span>
        <select name="locality" required defaultValue="" className={inputClass}>
          <option value="" disabled>{t.auth.chooseLocality}</option>
          {byName(localities, locale).map((l) => <option key={l.slug} value={l.slug}>{locale === "cy" ? l.name_cy : l.name_en}</option>)}
        </select>
      </label>
      <fieldset>
        <legend className="font-medium">{i.interestType}</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {INTEREST_TYPES.map((type, idx) => (
            <label key={type} className="flex items-center gap-2">
              <input type="radio" name="interestType" value={type} defaultChecked={idx === 0} required />
              {i.types[type]}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="font-medium">{i.topics}</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {TOPICS.filter((topic) => (topic === "freebay" || topic === "for_sale" ? markets[topic] : true)).map((topic) => (
            <label key={topic} className="flex items-center gap-2">
              <input type="checkbox" name="topics" value={topic} />
              {t.nav[topicNav[topic]]}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex items-start gap-2">
        <input type="checkbox" name="earlyAccess" className="mt-1" />
        <span>{i.earlyAccess}</span>
      </label>
      <label className="flex items-start gap-2">
        <input type="checkbox" name="marketing" className="mt-1" />
        <span>{i.marketing}</span>
      </label>
      {/* Honeypot for bots: hidden from people and assistive technology. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 overflow-hidden">
        <label>Website<input type="text" name="website" tabIndex={-1} autoComplete="off" /></label>
      </div>
      <div className="rounded-md bg-sea-50 p-3 text-sm text-slate-700">{i.privacyNote}{" "}
        <a className="font-semibold text-teal-700 underline" href={withBase(href(locale, "privacy"))} target="_blank">{t.legal.privacy.title}</a>
      </div>
      <label className="flex items-start gap-2">
        <input type="checkbox" name="privacy" required className="mt-1" />
        <span>{i.privacy}</span>
      </label>
      <button type="submit" disabled={pending || !consentVersion} className="w-full rounded-md bg-teal-600 px-4 py-2.5 font-semibold text-white hover:bg-teal-700 disabled:opacity-60">
        {i.submit}
      </button>
      {outcome && <Notice tone={outcome === "unavailable" ? "info" : "error"}>{messages[outcome]}</Notice>}
    </form>
  );
}

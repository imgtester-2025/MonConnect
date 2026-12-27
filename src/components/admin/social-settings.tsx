"use client";

import { useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonPrimary, card, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { refreshSiteState } from "@/components/site-state";
import { format } from "@/lib/i18n";
import { parseSocialLinks, socialAddress, socialLabels, socialNetworks, type SocialLinks } from "@/lib/social";

/** The addresses behind the social links at the bottom of every page. */
export function SocialSettings() {
  const { supabase, t } = useAdmin();
  const s = t.admin.settings;
  const [draft, setDraft] = useState<SocialLinks | null>(null);
  const feedback = useFeedback(t);
  useEffect(() => {
    void supabase.from("site_settings").select("value").eq("key", "social.links").maybeSingle()
      .then(({ data, error }) => (error ? feedback.fail(error) : setDraft(parseSocialLinks(data?.value))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  if (!draft) return feedback.node;

  return (
    <form
      noValidate
      aria-labelledby="social-settings-heading"
      className={card}
      onSubmit={async (e) => {
        e.preventDefault();
        const value = { ...draft };
        for (const n of socialNetworks) {
          const address = socialAddress(n, draft[n]);
          if (address === null) return feedback.fail(format(s.socialInvalid, { network: socialLabels[n] }));
          value[n] = address;
        }
        const { data, error } = await supabase.from("site_settings").update({ value }).eq("key", "social.links").select("key");
        if (error || !data?.length) return feedback.fail(error ?? t.auth.genericError);
        setDraft(value);
        feedback.ok(t.admin.common.saved);
        void refreshSiteState();
      }}
    >
      <h2 id="social-settings-heading" className="text-lg font-bold text-sea-900">{s.socialTitle}</h2>
      <p className="mt-1 text-sm text-slate-600">{s.socialIntro}</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {socialNetworks.map((n) => (
          <label key={n} className="block text-sm font-medium">
            {socialLabels[n]}
            <input name={`social-${n}`} type="url" value={draft[n]} maxLength={300} placeholder="https://" className={inputClass}
              onChange={(e) => setDraft({ ...draft, [n]: e.target.value })} />
          </label>
        ))}
      </div>
      <button type="submit" className={`${buttonPrimary} mt-3`}>{t.admin.common.save}</button>
      {feedback.node}
    </form>
  );
}

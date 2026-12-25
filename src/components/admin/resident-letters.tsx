"use client";

import { useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonPrimary, buttonSecondary } from "@/components/admin/ui";
import { LogoMark } from "@/components/logo";
import { Puffin } from "@/components/pass/pass-card";
import { publicEnv } from "@/lib/env";
import { format, getDictionary } from "@/lib/i18n";
import { siteNames } from "@/lib/i18n/config";
import { operatorComplete, parseOperator, type Operator } from "@/lib/operator";
import { longDate } from "@/lib/pass";

export interface Letter { id: string; name: string; address_line1: string; address_line2: string | null; town: string; postcode: string; code: string; expires: string }

/** One bilingual A4 letter each, with the address placed for a DL window envelope. Codes can't be shown again. */
export function LetterSheet({ letters, onClose }: { letters: Letter[]; onClose: () => void }) {
  const { supabase, t } = useAdmin();
  const a = t.pass.admin.residents;
  const [operator, setOperator] = useState<Operator | null>(null);
  useEffect(() => {
    void supabase.from("site_settings").select("value").eq("key", "legal.operator").maybeSingle()
      .then(({ data }) => setOperator(parseOperator(data?.value)));
  }, [supabase]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 print:hidden">
        <button type="button" className={buttonPrimary} disabled={!operator} onClick={() => window.print()}>{a.printNow}</button>
        <button type="button" className={buttonSecondary} onClick={onClose}>{a.closeLetters}</button>
      </div>
      <p className="text-slate-700 print:hidden">{a.printLettersIntro}</p>
      {operator && !operatorComplete(operator) && (
        <p role="status" className="rounded-md bg-sun-300/60 p-3 text-sm font-semibold text-sea-900 print:hidden" data-letterhead-missing>{a.letterheadMissing}</p>
      )}
      <div className="overflow-x-auto print:overflow-visible">
        <div className="pass-print-sheet w-fit bg-white">
          {letters.map((l) => <LetterPage key={l.id} letter={l} operator={operator} />)}
        </div>
      </div>
    </div>
  );
}

/** Colours sit in SVG and borders, which print even when a browser leaves out page backgrounds. */
function LetterPage({ letter: l, operator }: { letter: Letter; operator: Operator | null }) {
  const site = publicEnv.NEXT_PUBLIC_SITE_URL.replace(/\/+$/, "");
  const legal = { en: getDictionary("en").legal.operator, cy: getDictionary("cy").legal.operator };
  const today = new Date().toISOString().slice(0, 10);
  const contact = operator ? [operator.name, operator.address.replace(/\s*\n\s*/g, ", "), operator.email].filter(Boolean) : [];
  return (
    <article className="pass-print-page flex h-[275mm] w-[190mm] flex-col text-[10.5pt] leading-snug text-black" data-resident-letter>
      <header className="flex h-[30mm] flex-none flex-col justify-between" data-letterhead>
        <div className="flex items-center gap-[4mm] px-[10mm] pt-[2mm]">
          <LogoMark className="h-[17mm] w-[17mm] flex-none" />
          <div className="font-display text-sea-900">
            <p className="text-[21pt] font-semibold leading-none">{siteNames.en}</p>
            <p lang="cy" className="mt-[1.5mm] text-[13pt] font-medium leading-none text-teal-700">{siteNames.cy}</p>
          </div>
          <p className="ml-auto text-right text-[9.5pt] text-sea-900">{site.replace(/^https?:\/\/(www\.)?/, "")}</p>
        </div>
        <Waves className="h-[7mm] w-full" />
      </header>

      <div className="flex-1 px-[10mm]">
        <div className="mt-[10mm] flex h-[38mm] justify-between">
          <address className="whitespace-pre-line not-italic">
            {[l.name, l.address_line1, l.address_line2, l.town, l.postcode].filter(Boolean).join("\n")}
          </address>
          <p className="text-right"><span lang="cy" className="block">{longDate(today, "cy")}</span><span className="block">{longDate(today, "en")}</span></p>
        </div>

        <div className="flex items-center justify-center gap-[8mm] rounded-[5mm] border-[0.8mm] border-sun-400 px-[6mm] py-[4mm]">
          <svg viewBox="0 0 106 130" aria-hidden="true" className="h-[24mm] flex-none"><Puffin x={0} y={0} scale={1} /></svg>
          <div className="text-center">
            <p className="text-[9.5pt] font-semibold text-teal-700"><span lang="cy">{getDictionary("cy").pass.letter.codeLabel}</span> · {getDictionary("en").pass.letter.codeLabel}</p>
            <p className="font-mono text-[26pt] font-bold tracking-widest text-sea-900" data-letter-code>{l.code}</p>
          </div>
        </div>

        {(["cy", "en"] as const).map((lang) => {
          const x = getDictionary(lang).pass.letter;
          return (
            <section key={lang} lang={lang} className="mt-[7mm] space-y-[2mm]">
              <p>{format(x.greeting, { name: l.name })}</p>
              <p className="font-display text-[14pt] font-semibold text-sea-900">{x.title}</p>
              <p>{format(x.body, { url: `${site}/${lang}/account/puffin-card/` })}</p>
              <p>{format(x.expires, { date: longDate(l.expires, lang) })}</p>
              <p>{x.notYou}</p>
            </section>
          );
        })}
      </div>

      <footer className="flex-none px-[10mm] text-center text-[8.5pt] text-slate-700" data-letter-footer>
        <div className="border-t-[0.5mm] border-mint-300 pt-[3mm]">
          <p lang="cy">{getDictionary("cy").pass.letter.independent}</p>
          <p>{getDictionary("en").pass.letter.independent}</p>
          {contact.length > 0 && <p className="mt-[1.5mm] font-semibold text-sea-900">{contact.join(" · ")}</p>}
          {operator?.company_number && <p>{legal.cy.company} / {legal.en.company}: {operator.company_number}</p>}
        </div>
      </footer>
    </article>
  );
}

function Waves({ className }: { className: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 1440 60" preserveAspectRatio="none" className={className}>
      <path d="M0 22c120-26 240-26 360 0s240 26 360 0 240-26 360 0 240 26 360 0v14c-120 24-240 24-360 0s-240-24-360 0-240 24-360 0-240-24-360 0z" fill="#ffc93c" />
      <path d="M0 36c120-24 240-24 360 0s240 24 360 0 240-24 360 0 240 24 360 0v10c-120 22-240 22-360 0s-240-22-360 0-240 22-360 0-240-22-360 0z" fill="#8fd5c3" />
    </svg>
  );
}

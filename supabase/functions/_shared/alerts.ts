// The alert email to the administrator about reports, held posts and new feedback. Shared with the unit tests:
// no Deno- or Node-specific APIs here.

export interface Alert {
  id: string;
  kind: "report" | "held" | "test" | "feedback";
  urgent: boolean;
  at: string;
  about: string | null;
  reasons: string[] | null;
  title: string | null;
}
export interface AlertBatch {
  to: string;
  locale: string;
  alerts: Alert[];
}

type Words = Record<string, string>;

const about: Record<"en" | "cy", Words> = {
  en: { listing: "Listing", event: "Event", review: "Review", job: "Job", message: "Private message", business: "Business page", member: "Member", update: "Notice" },
  cy: { listing: "Hysbyseb", event: "Digwyddiad", review: "Adolygiad", job: "Swydd", message: "Neges breifat", business: "Tudalen fusnes", member: "Aelod", update: "Hysbysiad" },
};
const feedbackKinds: Record<"en" | "cy", Words> = {
  en: { idea: "Idea", problem: "Problem", other: "Something else" },
  cy: { idea: "Syniad", problem: "Problem", other: "Rhywbeth arall" },
};
const reportReasons: Record<"en" | "cy", Words> = {
  en: { spam: "Spam", scam: "Scam or fraud", offensive: "Offensive", prohibited_item: "Prohibited item", misleading: "Misleading", safety: "Safety concern", other: "Other" },
  cy: { spam: "Sbam", scam: "Sgam neu dwyll", offensive: "Sarhaus", prohibited_item: "Eitem waharddedig", misleading: "Camarweiniol", safety: "Pryder diogelwch", other: "Arall" },
};
const reviewReasons: Record<"en" | "cy", Words> = {
  en: { spam: "Spam or advertising", scam: "Fake or paid review", prohibited_item: "Not allowed here", misleading: "Not a genuine experience" },
  cy: { spam: "Sbam neu hysbysebu", scam: "Adolygiad ffug neu wedi'i dalu amdano", prohibited_item: "Ddim yn cael ei ganiatáu yma", misleading: "Ddim yn brofiad go iawn" },
};
const holdReasons: Record<"en" | "cy", Words> = {
  en: {
    child_safety: "Child safety", weapons: "Weapons", drugs: "Drugs or medicines", sexual: "Sexual content", swearing: "Swearing or abuse",
    animals: "Live animals", scams: "Possible scam", photos: "Photos to check", unchecked: "The AI check couldn't be done", unsure: "The bot wasn't sure", reported: "Posted by a member with an open report",
  },
  cy: {
    child_safety: "Diogelwch plant", weapons: "Arfau", drugs: "Cyffuriau neu feddyginiaethau", sexual: "Cynnwys rhywiol", swearing: "Rhegi neu gam-drin",
    animals: "Anifeiliaid byw", scams: "Twyll posibl", photos: "Lluniau i'w gwirio", unchecked: "Doedd dim modd gwneud y gwiriad AI", unsure: "Doedd y bot ddim yn siŵr", reported: "Postiwyd gan aelod ag adroddiad heb ei drin",
  },
};

const copy = {
  en: {
    urgent: "URGENT: ",
    subject: "{count} to check on Hello Anglesey",
    reported: "Reported",
    held: "Held by the automatic checks, not visible to anyone else",
    flagged: "Flagged by the automatic checks",
    feedback: "Sent from the feedback page",
    feedbackSubject: "New feedback on Hello Anglesey ({count})",
    readFeedback: "Read the feedback",
    reports: "Open the reports",
    queue: "Open the approval queue",
    urgentIntro: "At least one of these looks serious, so please look as soon as you can.",
    more: "Reported posts stay visible until you act. Sign in to Admin to see the full details.",
    testSubject: "Test: Hello Anglesey email alerts work",
    test: "This is a test. Alerts about reported and held posts, and new feedback, will come to this address.",
    footer: "Change where these go, or turn them off, in Admin → Settings → Email alerts.",
  },
  cy: {
    urgent: "BRYS: ",
    subject: "{count} i'w gwirio ar Helo Môn",
    reported: "Wedi'i adrodd",
    held: "Wedi'i ddal gan y gwiriadau awtomatig, heb fod yn weladwy i neb arall",
    flagged: "Wedi'i nodi gan y gwiriadau awtomatig",
    feedback: "Wedi'i anfon o'r dudalen adborth",
    feedbackSubject: "Adborth newydd ar Helo Môn ({count})",
    readFeedback: "Darllen yr adborth",
    reports: "Agor yr adroddiadau",
    queue: "Agor y ciw cymeradwyo",
    urgentIntro: "Mae o leiaf un o'r rhain yn edrych yn ddifrifol, felly edrychwch cyn gynted ag y gallwch.",
    more: "Mae postiadau sydd wedi'u hadrodd yn aros yn weladwy nes i chi weithredu. Mewngofnodwch i Admin i weld y manylion llawn.",
    testSubject: "Prawf: mae rhybuddion e-bost Helo Môn yn gweithio",
    test: "Prawf yw hwn. Bydd rhybuddion am bostiadau sydd wedi'u hadrodd neu eu dal, ac adborth newydd, yn dod i'r cyfeiriad hwn.",
    footer: "Newidiwch i ble mae'r rhain yn mynd, neu eu diffodd, yn Admin → Gosodiadau → Rhybuddion e-bost.",
  },
} as const;

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** A member wrote the title, so nothing in it may become a link or a new line. */
const plainTitle = (s: string) => s.replace(/\s+/g, " ").replace(/:\/\//g, " ").replace(/(\w)\.(?=\w)/g, "$1 ").trim();

function why(alert: Alert, locale: "en" | "cy"): string {
  const reasons = alert.reasons ?? [];
  if (alert.kind === "report") {
    const reason = reasons[0] ?? "other";
    // Private messages are reported without being asked why.
    if (alert.about === "message") return "";
    return (alert.about === "review" && reviewReasons[locale][reason]) || reportReasons[locale][reason] || reportReasons[locale].other;
  }
  const names = reasons.flatMap((r) => {
    const [source, category] = r.split(":");
    return (source === "bot" || source === "bot_suggests" || r === "flag:reported") && holdReasons[locale][category] ? [holdReasons[locale][category]] : [];
  });
  return [...new Set(names)].join(", ") || copy[locale].flagged;
}

export function alertEmail(batch: AlertBatch, siteUrl: string): { subject: string; text: string; html: string } {
  const locale = batch.locale === "cy" ? "cy" : "en";
  const c = copy[locale];
  const real = batch.alerts.filter((a) => a.kind !== "test");
  const admin = `${siteUrl.replace(/\/+$/, "")}/${locale}/admin/`;
  const page = `${admin}moderation/`;
  const date = new Intl.DateTimeFormat(locale === "cy" ? ["cy-GB", "en-GB"] : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/London" });

  const items = real.map((a) => {
    const when = date.format(new Date(a.at));
    if (a.kind === "feedback") return { head: feedbackKinds[locale][a.about ?? ""] ?? feedbackKinds[locale].other, detail: `${c.feedback} · ${when}` };
    const title = a.title ? plainTitle(a.title) : "";
    return {
      head: `${a.urgent ? c.urgent : ""}${about[locale][a.about ?? ""] ?? ""}${title ? `: “${title}”` : ""}`,
      detail: [a.kind === "report" ? c.reported : c.held, why(a, locale), when].filter(Boolean).join(" · "),
    };
  });
  const links = [
    ...(real.some((a) => a.kind === "report") ? [{ label: c.reports, url: `${page}#reports` }] : []),
    ...(real.some((a) => a.kind === "held") ? [{ label: c.queue, url: `${page}#queue` }] : []),
    ...(real.some((a) => a.kind === "feedback") ? [{ label: c.readFeedback, url: `${admin}feedback/#inbox` }] : []),
  ];
  const urgent = real.some((a) => a.urgent);
  const intro = real.length === 0 ? c.test : urgent ? c.urgentIntro : "";
  const subject = real.length === 0 ? c.testSubject : `${urgent ? c.urgent : ""}${(real.every((a) => a.kind === "feedback") ? c.feedbackSubject : c.subject).replace("{count}", String(real.length))}`;
  const outro = real.some((a) => a.kind === "report") ? c.more : "";

  const text = [
    intro, ...items.map((i) => `${i.head}\n${i.detail}`), ...links.map((l) => `${l.label}: ${l.url}`), outro, c.footer,
  ].filter(Boolean).join("\n\n");
  const html = `<!doctype html><html lang="${locale}"><body style="font-family:Arial,sans-serif;color:#0a2e4a;max-width:560px">
${intro ? `<p>${escapeHtml(intro)}</p>` : ""}
${items.map((i) => `<p style="border-left:4px solid #0f8486;padding-left:12px"><strong>${escapeHtml(i.head)}</strong><br><span style="font-size:14px">${escapeHtml(i.detail)}</span></p>`).join("\n")}
${links.map((l) => `<p><a href="${escapeHtml(l.url)}" style="background:#0f8486;color:#fff;padding:12px 16px;border-radius:6px;text-decoration:none;display:inline-block">${escapeHtml(l.label)}</a></p>`).join("\n")}
${outro ? `<p style="font-size:14px">${escapeHtml(outro)}</p>` : ""}
<p style="font-size:13px;color:#555">${escapeHtml(c.footer)}</p></body></html>`;
  return { subject, text, html };
}

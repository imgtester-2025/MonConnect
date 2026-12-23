// Pure helpers shared by the "interest" Edge Function and the unit tests.
// No Deno- or Node-specific APIs here.

export const TOPICS = ["travel", "eat_drink", "places", "events", "freebay", "for_sale", "businesses", "updates"] as const;
export const INTEREST_TYPES = ["resident", "business", "both", "organisation"] as const;
export type Topic = (typeof TOPICS)[number];
export type InterestType = (typeof INTEREST_TYPES)[number];
export type Locale = "en" | "cy";

export interface InterestInput {
  email: string;
  locality: string;
  topics: Topic[];
  interestType: InterestType;
  locale: Locale;
  wantsEarlyAccess: boolean;
  marketingConsent: boolean;
  consentVersion: string;
}

export type ParseResult = { ok: true; value: InterestInput } | { ok: false; error: string };

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function parseInterest(body: unknown): ParseResult {
  if (!body || typeof body !== "object") return { ok: false, error: "invalid_body" };
  const b = body as Record<string, unknown>;
  const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
  if (!EMAIL.test(email) || email.length > 254) return { ok: false, error: "invalid_email" };
  const locality = typeof b.locality === "string" ? b.locality : "";
  if (!/^[a-z0-9-]{1,60}$/.test(locality)) return { ok: false, error: "invalid_locality" };
  const topics = Array.isArray(b.topics) ? b.topics.filter((t): t is Topic => TOPICS.includes(t as Topic)) : [];
  const interestType = INTEREST_TYPES.includes(b.interestType as InterestType) ? (b.interestType as InterestType) : null;
  if (!interestType) return { ok: false, error: "invalid_interest_type" };
  const locale: Locale = b.locale === "cy" ? "cy" : "en";
  if (b.acceptPrivacy !== true) return { ok: false, error: "privacy_not_accepted" };
  const consentVersion = typeof b.consentVersion === "string" && /^[\w.-]{1,40}$/.test(b.consentVersion) ? b.consentVersion : null;
  if (!consentVersion) return { ok: false, error: "invalid_consent_version" };
  // Honeypot: real people never fill this hidden field.
  if (typeof b.website === "string" && b.website.length > 0) return { ok: false, error: "rejected" };
  return {
    ok: true,
    value: {
      email,
      locality,
      topics: [...new Set(topics)],
      interestType,
      locale,
      wantsEarlyAccess: b.wantsEarlyAccess === true,
      marketingConsent: b.marketingConsent === true,
      consentVersion,
    },
  };
}

export function randomToken(bytes = 32): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function interestLinks(siteUrl: string, locale: Locale, verifyToken: string, unsubscribeToken: string) {
  const base = siteUrl.replace(/\/+$/, "");
  return {
    verify: `${base}/${locale}/register-interest/verify/?token=${verifyToken}`,
    manage: `${base}/${locale}/register-interest/manage/?token=${unsubscribeToken}`,
  };
}

const copy = {
  en: {
    subject: "Confirm your interest in Hello Anglesey",
    intro: "Thanks for registering your interest in Hello Anglesey, a community platform being built for Anglesey.",
    action: "Please confirm your email address:",
    button: "Confirm my email",
    note: "This link works for 48 hours. Registering doesn't create a Hello Anglesey account, and the platform isn't live yet. We'll only email you about Hello Anglesey's launch and the choices you made.",
    manage: "Change your mind? Unsubscribe or delete your details:",
    ignore: "If you didn't sign up, ignore this email and nothing more will happen.",
  },
  cy: {
    subject: "Cadarnhewch eich diddordeb yn Helo Môn",
    intro: "Diolch am gofrestru eich diddordeb yn Helo Môn, platfform cymunedol sy'n cael ei adeiladu ar gyfer Ynys Môn.",
    action: "Cadarnhewch eich cyfeiriad e-bost:",
    button: "Cadarnhau fy e-bost",
    note: "Mae'r ddolen hon yn gweithio am 48 awr. Nid yw cofrestru'n creu cyfrif Helo Môn, ac nid yw'r platfform yn fyw eto. Byddwn ond yn anfon e-bost atoch am lansiad Helo Môn a'r dewisiadau a wnaethoch.",
    manage: "Wedi newid eich meddwl? Dad-danysgrifiwch neu dilëwch eich manylion:",
    ignore: "Os na wnaethoch chi gofrestru, anwybyddwch yr e-bost hwn ac ni fydd dim byd arall yn digwydd.",
  },
} as const;

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function verificationEmail(locale: Locale, links: { verify: string; manage: string }) {
  const c = copy[locale];
  const text = [c.intro, "", c.action, links.verify, "", c.note, "", c.manage, links.manage, "", c.ignore].join("\n");
  const html = `<!doctype html><html lang="${locale}"><body style="font-family:Arial,sans-serif;color:#0a2e4a;max-width:560px">
<p>${escapeHtml(c.intro)}</p><p>${escapeHtml(c.action)}</p>
<p><a href="${escapeHtml(links.verify)}" style="background:#0f8486;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;display:inline-block">${escapeHtml(c.button)}</a></p>
<p style="font-size:14px">${escapeHtml(c.note)}</p>
<p style="font-size:13px">${escapeHtml(c.manage)} <a href="${escapeHtml(links.manage)}">${escapeHtml(links.manage)}</a></p>
<p style="font-size:13px;color:#555">${escapeHtml(c.ignore)}</p></body></html>`;
  return { subject: c.subject, text, html };
}

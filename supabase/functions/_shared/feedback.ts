// Pure helpers shared by the "feedback" Edge Function, the website and the unit tests.
// No Deno- or Node-specific APIs here.

export const FEEDBACK_KINDS = ["idea", "problem", "other"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];
export const MESSAGE_MIN = 5;
export const MESSAGE_MAX = 3000;
/** Names the form in Cloudflare's check, so a check passed on the sign-in form can't be used here. */
export const TURNSTILE_ACTION = "feedback";

export interface FeedbackInput {
  kind: FeedbackKind;
  message: string;
  name: string | null;
  email: string | null;
  locale: "en" | "cy";
  token: string;
}
export type FeedbackResult = { ok: true; value: FeedbackInput } | { ok: false; error: string };

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export function parseFeedback(body: unknown): FeedbackResult {
  if (!body || typeof body !== "object") return { ok: false, error: "invalid_body" };
  const b = body as Record<string, unknown>;
  // Honeypot: real people never see or fill this field.
  if (text(b.website)) return { ok: false, error: "rejected" };
  const kind = FEEDBACK_KINDS.find((k) => k === b.kind);
  if (!kind) return { ok: false, error: "invalid_kind" };
  const message = text(b.message);
  if (message.length < MESSAGE_MIN || message.length > MESSAGE_MAX) return { ok: false, error: "invalid_message" };
  const name = text(b.name);
  if (name.length > 80) return { ok: false, error: "invalid_name" };
  const email = text(b.email).toLowerCase();
  if (email && (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))) return { ok: false, error: "invalid_email" };
  const token = text(b.token);
  if (!token || token.length > 2048) return { ok: false, error: "check_failed" };
  return { ok: true, value: { kind, message, name: name || null, email: email || null, locale: b.locale === "cy" ? "cy" : "en", token } };
}

/** Asks Cloudflare whether a person passed the check. "unavailable" when there is no clear answer: never taken as a pass. */
export async function checkHuman(
  { secret, token, ip }: { secret: string; token: string; ip: string },
  request: typeof fetch = fetch,
): Promise<"passed" | "failed" | "unavailable"> {
  try {
    const res = await request("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret, response: token, ...(ip ? { remoteip: ip } : {}) }),
      signal: AbortSignal.timeout(10_000),
    });
    const reply = (await res.json()) as { success?: boolean; action?: string; "error-codes"?: string[] };
    if (reply.success === true) return reply.action === TURNSTILE_ACTION ? "passed" : "failed";
    // A wrong secret or a fault at Cloudflare is our problem to fix, not the visitor's.
    const ours = ["missing-input-secret", "invalid-input-secret", "bad-request", "internal-error"];
    return res.status >= 500 || (reply["error-codes"] ?? []).some((code) => ours.includes(code)) ? "unavailable" : "failed";
  } catch {
    return "unavailable";
  }
}

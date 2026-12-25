import type { Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";

export const inviteParam = "invite";

/** The token in a page address, or null when there isn't one that could be real. */
export function inviteToken(search: string): string | null {
  const token = new URLSearchParams(search).get(inviteParam) ?? "";
  return /^[0-9a-f]{48}$/.test(token) ? token : null;
}

/** The link to send: the founding page explains the offer first, then carries the invitation on to sign-up. */
export function inviteLink(base: string, locale: Locale, token: string): string {
  return `${base}${href(locale, "founding-business")}?${inviteParam}=${token}`;
}

export type InvitationState = "unused" | "used" | "cancelled" | "expired";

export function invitationState(i: { accepted_at: string | null; revoked_at: string | null; expires_at: string }, now = Date.now()): InvitationState {
  if (i.accepted_at) return "used";
  if (i.revoked_at) return "cancelled";
  return Date.parse(i.expires_at) > now ? "unused" : "expired";
}

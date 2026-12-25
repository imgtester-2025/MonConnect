import { describe, expect, it } from "vitest";
import { invitationState, inviteLink, inviteToken } from "@/lib/invitations";

const token = "0123456789abcdef".repeat(3);

describe("invitation links", () => {
  it("survive the trip through the address bar", () => {
    const link = new URL(inviteLink("https://example.org/site", "cy", token));
    expect(link.pathname).toContain("/site/cy/founding-business");
    expect(inviteToken(link.search)).toBe(token);
  });
  it("ignore anything that can't be a token", () => {
    for (const bad of ["", "?invite=", "?invite=abc", `?invite=${token}0`, `?invite=${token.toUpperCase()}`]) expect(inviteToken(bad)).toBeNull();
  });
  it("say what has happened to them", () => {
    const now = Date.parse("2027-01-10T12:00:00Z");
    const base = { accepted_at: null, revoked_at: null, expires_at: "2027-01-11T00:00:00Z" };
    expect(invitationState(base, now)).toBe("unused");
    expect(invitationState({ ...base, expires_at: "2027-01-10T00:00:00Z" }, now)).toBe("expired");
    expect(invitationState({ ...base, revoked_at: "2027-01-09T00:00:00Z" }, now)).toBe("cancelled");
    expect(invitationState({ ...base, accepted_at: "2027-01-09T00:00:00Z" }, now)).toBe("used");
  });
});

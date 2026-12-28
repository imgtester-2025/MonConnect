import { describe, expect, it, vi } from "vitest";
import { checkHuman, parseFeedback } from "../../supabase/functions/_shared/feedback";

const good = { kind: "idea", message: "  More bus times please  ", name: "", email: " Sian@Example.test ", locale: "cy", token: "tok", website: "" };

describe("feedback messages", () => {
  it("tidies a good message and leaves out what wasn't given", () => {
    expect(parseFeedback(good)).toEqual({
      ok: true, value: { kind: "idea", message: "More bus times please", name: null, email: "sian@example.test", locale: "cy", token: "tok" },
    });
  });
  it("refuses anything incomplete, too long or filled in by a robot", () => {
    const error = (over: object) => {
      const r = parseFeedback({ ...good, ...over });
      return r.ok ? null : r.error;
    };
    expect(error({ website: "https://spam.example" })).toBe("rejected");
    expect(error({ kind: "advert" })).toBe("invalid_kind");
    expect(error({ message: "    " })).toBe("invalid_message");
    expect(error({ message: "x".repeat(3001) })).toBe("invalid_message");
    expect(error({ email: "nobody" })).toBe("invalid_email");
    expect(error({ token: undefined })).toBe("check_failed");
    expect(parseFeedback(null).ok).toBe(false);
  });
});

describe("the bot check", () => {
  const ask = (body: object, status = 200) => {
    const request = vi.fn(async () => new Response(JSON.stringify(body), { status }));
    return { request, result: checkHuman({ secret: "s", token: "t", ip: "" }, request as unknown as typeof fetch) };
  };
  it("passes only a check made on this form", async () => {
    expect(await ask({ success: true, action: "feedback" }).result).toBe("passed");
    expect(await ask({ success: true, action: "" }).result).toBe("failed");
    expect(await ask({ success: false, "error-codes": ["timeout-or-duplicate"] }).result).toBe("failed");
  });
  it("never lets a message through when Cloudflare can't answer", async () => {
    expect(await ask({ success: false, "error-codes": ["invalid-input-secret"] }).result).toBe("unavailable");
    expect(await checkHuman({ secret: "s", token: "t", ip: "" }, (async () => { throw new Error("offline"); }) as typeof fetch)).toBe("unavailable");
  });
});

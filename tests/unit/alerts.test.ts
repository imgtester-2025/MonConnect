import { describe, expect, it } from "vitest";
import { alertEmail, type Alert } from "../../supabase/functions/_shared/alerts";

const alert = (over: Partial<Alert>): Alert => ({ id: "1", kind: "report", urgent: false, at: "2026-12-27T18:00:00Z", about: "listing", reasons: ["spam"], title: "Old boat", ...over });
const mail = (alerts: Alert[], locale = "en") => alertEmail({ to: "a@example.test", locale, alerts }, "https://example.test/");

describe("alert emails", () => {
  it("says what was reported, why and where to act", () => {
    const { subject, text } = mail([alert({})]);
    expect(subject).toBe("1 to check on Hello Anglesey");
    expect(text).toContain("Listing: “Old boat”");
    expect(text).toContain("Reported · Spam · 27 Dec 2026, 18:00");
    expect(text).toContain("https://example.test/en/admin/moderation/#reports");
    expect(text).not.toContain("#queue");
  });

  it("marks serious ones urgent in the subject", () => {
    const { subject, text } = mail([alert({ urgent: true, reasons: ["safety"] }), alert({ kind: "held", reasons: ["bot:photos", "category_approval"] })]);
    expect(subject).toBe("URGENT: 2 to check on Hello Anglesey");
    expect(text).toContain("Photos to check");
    expect(text).toContain("/en/admin/moderation/#queue");
  });

  it("never lets a member's title become a link or markup", () => {
    const { html, text } = mail([alert({ title: "<b>Win</b> at https://bad.example/x\nnow" })]);
    expect(html).not.toContain("<b>");
    expect(html + text).not.toContain("bad.example");
    expect(text).toContain("now”");
  });

  it("tells the administrator about feedback, with a link and never its words", () => {
    const { subject, text } = mail([alert({ kind: "feedback", about: "idea", reasons: null, title: null })]);
    expect(subject).toBe("New feedback on Hello Anglesey (1)");
    expect(text).toContain("Idea\nSent from the feedback page");
    expect(text).toContain("https://example.test/en/admin/feedback/#inbox");
    expect(mail([alert({}), alert({ kind: "feedback", about: "idea", reasons: null, title: null })]).subject).toBe("2 to check on Hello Anglesey");
  });

  it("is in Welsh for a Welsh administrator, and has a test message", () => {
    expect(mail([alert({ about: "review", reasons: ["scam"], title: null })], "cy").text).toContain("Adolygiad ffug");
    expect(mail([alert({ kind: "test", about: null, reasons: null, title: null })]).subject).toMatch(/^Test/);
  });
});

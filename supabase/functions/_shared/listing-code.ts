// The code a new member types in to publish a listing: making it, and the email that carries it.

/** Six digits, each as likely as any other. */
export function newCode(): string {
  const box = new Uint32Array(1);
  // Numbers past the last full million would make some codes likelier than others.
  do crypto.getRandomValues(box); while (box[0] >= 4_294_000_000);
  return String(box[0] % 1_000_000).padStart(6, "0");
}

const copy = {
  en: {
    subject: "Your code to publish a listing on Hello Anglesey",
    intro: "Your code to publish “{title}” on Hello Anglesey is:",
    use: "Type it into the listing's page. It works for one hour.",
    warn: "Never give this code to anyone. If you didn't ask for it, ignore this email and nothing will be published.",
  },
  cy: {
    subject: "Eich cod i gyhoeddi hysbyseb ar Helo Môn",
    intro: "Eich cod i gyhoeddi “{title}” ar Helo Môn yw:",
    use: "Teipiwch y cod ar dudalen yr hysbyseb. Mae'n gweithio am awr.",
    warn: "Peidiwch byth â rhoi'r cod hwn i neb. Os na wnaethoch chi ofyn amdano, anwybyddwch yr e-bost hwn ac ni chaiff dim ei gyhoeddi.",
  },
} as const;

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function listingCodeEmail(code: string, title: string, locale: string): { subject: string; text: string; html: string } {
  const c = copy[locale === "cy" ? "cy" : "en"];
  // A function, so that "$&" in a title stays as it was typed.
  const intro = c.intro.replace("{title}", () => title.replace(/\s+/g, " ").trim());
  return {
    subject: c.subject,
    text: [intro, code, c.use, c.warn].join("\n\n"),
    html: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#12313f;max-width:480px">
<p>${escapeHtml(intro)}</p><p style="font-size:32px;font-weight:bold;letter-spacing:4px">${code}</p><p>${escapeHtml(c.use)}</p><p>${escapeHtml(c.warn)}</p></div>`,
  };
}

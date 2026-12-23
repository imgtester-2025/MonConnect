// Pure helpers for the pass-wallet Edge Function, unit tested in tests/unit/wallet.test.ts.
// They build what Google Wallet and Apple Wallet need; signing happens in the function.

export interface WalletPass {
  id: string;
  card_number: string;
  verify_token: string;
  name_on_card: string;
  design: string;
  valid_until: string;
  demo: boolean;
  categories_en: string;
  categories_cy: string;
}

/** Background and text colours per card design, matching the printed cards. */
export const walletColours: Record<string, { bg: string; fg: string; label: string }> = {
  clifftop: { bg: "#ffc93c", fg: "#0b3954", label: "#0b3954" },
  puffin_island: { bg: "#00837f", fg: "#ffffff", label: "#e3f6f0" },
  beach_huts: { bg: "#ffffff", fg: "#0b3954", label: "#d64535" },
  big_beak: { bg: "#14213d", fg: "#ffffff", label: "#ffc93c" },
  dark_skies: { bg: "#0b3954", fg: "#e3f6f0", label: "#8fd5c3" },
  cymraeg: { bg: "#ffc93c", fg: "#0b3954", label: "#0b3954" },
};
const colours = (design: string) => walletColours[design] ?? walletColours.puffin_island;

export function walletVerifyUrl(siteUrl: string, token: string, design: string): string {
  return `${siteUrl.replace(/\/+$/, "")}/${design === "cymraeg" ? "cy" : "en"}/pass/?t=${encodeURIComponent(token)}`;
}

function rgb(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

function ukDate(date: string): string {
  const [y, m, d] = date.split("-");
  return `${d}/${m}/${y}`;
}

/** The claims of a "Save to Google Wallet" JWT: a generic pass class and the member's object. */
export function googleWalletClaims(pass: WalletPass, opts: { issuerId: string; serviceAccountEmail: string; siteUrl: string }) {
  const classId = `${opts.issuerId}.puffin_pass`;
  const title = pass.demo ? "Puffin Card (Demo)" : "Puffin Card";
  return {
    iss: opts.serviceAccountEmail,
    aud: "google",
    typ: "savetowallet",
    origins: [new URL(opts.siteUrl).origin],
    payload: {
      genericClasses: [{ id: classId }],
      genericObjects: [{
        id: `${opts.issuerId}.pass_${pass.id.replace(/-/g, "")}`,
        classId,
        state: "ACTIVE",
        cardTitle: { defaultValue: { language: "en-GB", value: title }, translatedValues: [{ language: "cy", value: pass.demo ? "Cerdyn Pâl (Demo)" : "Cerdyn Pâl" }] },
        header: { defaultValue: { language: "en-GB", value: pass.name_on_card } },
        subheader: { defaultValue: { language: "en-GB", value: pass.card_number } },
        hexBackgroundColor: colours(pass.design).bg,
        logo: { sourceUri: { uri: `${opts.siteUrl.replace(/\/+$/, "")}/images/pass/wallet-logo.png` } },
        barcode: { type: "QR_CODE", value: walletVerifyUrl(opts.siteUrl, pass.verify_token, pass.design), alternateText: pass.card_number },
        textModulesData: [
          { id: "covers", header: "Covers / Yn cynnwys", body: `${pass.categories_en}\n${pass.categories_cy}` },
          { id: "valid", header: "Valid until / Dilys tan", body: ukDate(pass.valid_until) },
        ],
        validTimeInterval: { end: { date: `${pass.valid_until}T23:59:59Z` } },
      }],
    },
  };
}

/** pass.json for an Apple Wallet generic pass. */
export function applePassJson(pass: WalletPass, opts: { passTypeId: string; teamId: string; siteUrl: string }) {
  const c = colours(pass.design);
  return {
    formatVersion: 1,
    passTypeIdentifier: opts.passTypeId,
    teamIdentifier: opts.teamId,
    serialNumber: pass.id,
    organizationName: "Hello Anglesey",
    description: pass.demo ? "Puffin Card (Demo)" : "Puffin Card",
    logoText: pass.demo ? "Puffin Card · Demo" : "Puffin Card",
    backgroundColor: rgb(c.bg),
    foregroundColor: rgb(c.fg),
    labelColor: rgb(c.label),
    expirationDate: `${pass.valid_until}T23:59:59Z`,
    barcodes: [{
      format: "PKBarcodeFormatQR",
      message: walletVerifyUrl(opts.siteUrl, pass.verify_token, pass.design),
      messageEncoding: "iso-8859-1",
      altText: pass.card_number,
    }],
    generic: {
      primaryFields: [{ key: "name", label: "Card holder / Deiliad", value: pass.name_on_card }],
      secondaryFields: [{ key: "valid", label: "Valid until / Dilys tan", value: ukDate(pass.valid_until) }],
      auxiliaryFields: [{ key: "number", label: "Card / Cerdyn", value: pass.card_number }],
      backFields: [
        { key: "covers", label: "Covers / Yn cynnwys", value: `${pass.categories_en}\n${pass.categories_cy}` },
        { key: "where", label: "Where to use it / Ble i'w ddefnyddio", value: `${opts.siteUrl.replace(/\/+$/, "")}/en/puffin-card/` },
      ],
    },
  };
}

/** manifest.json: the SHA-1 of every file in the pass, which the signature then covers. */
export async function appleManifest(files: Record<string, Uint8Array>): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [name, bytes] of Object.entries(files)) {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes as BufferSource));
    out[name] = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return out;
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

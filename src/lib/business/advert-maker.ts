import type { SupabaseClient } from "@supabase/supabase-js";
import type { PlacementSize } from "@/lib/business/model";

/** Draws a business's banner in the browser from a few words and an optional photo, at every size its space needs. */
export interface AdvertSpace extends PlacementSize {
  code: string;
  premium: boolean;
}

export interface Size {
  width: number;
  height: number;
}

export const advertThemes = {
  sea: { background: "#0b3954", text: "#ffffff", accent: "#ffc93c" },
  teal: { background: "#00706d", text: "#ffffff", accent: "#ffe9a8" },
  sun: { background: "#ffc93c", text: "#0b3954", accent: "#0b3954" },
  sand: { background: "#fbf3df", text: "#0b3954", accent: "#00706d" },
} as const;
export type AdvertTheme = keyof typeof advertThemes;

export const maxHeadline = 60;

export interface AdvertChoice {
  headline: string;
  theme: AdvertTheme;
  /** A space's code, or "" to let the site choose. */
  space: string;
  photo: File | null;
}

export const emptyAdvert: AdvertChoice = { headline: "", theme: "sea", space: "", photo: null };

/** Spaces a plan includes. The others are booked separately. */
export function standardSpaces<T extends AdvertSpace>(spaces: T[]): T[] {
  return spaces.filter((s) => !s.premium);
}

/** Every image size the advert needs, once each: one space's sizes, or all of them when the site chooses. */
export function advertSizes(spaces: AdvertSpace[], code: string): Size[] {
  const out: Size[] = [];
  for (const s of standardSpaces(spaces)) {
    if (code && s.code !== code) continue;
    const sizes: Size[] = [{ width: s.width, height: s.height }];
    if (s.mobile_width && s.mobile_height) sizes.push({ width: s.mobile_width, height: s.mobile_height });
    for (const size of sizes) if (!out.some((x) => x.width === size.width && x.height === size.height)) out.push(size);
  }
  return out;
}

/** Breaks text into lines no wider than `max`, or null when a single word is too wide. */
export function wrapText(text: string, max: number, measure: (s: string) => number): string[] | null {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (measure(word) > max) return null;
    const next = line ? `${line} ${word}` : word;
    if (measure(next) <= max) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  return line ? [...lines, line] : lines;
}

/** The largest type size at which the text fits the box. At the smallest, long text is cut with an ellipsis. */
export function fitText(text: string, box: Size, largest: number, smallest: number, measureAt: (s: string, px: number) => number): { px: number; lines: string[] } {
  for (let px = largest; px >= smallest; px -= 1) {
    const lines = wrapText(text, box.width, (s) => measureAt(s, px));
    if (lines && lines.length * px * 1.15 <= box.height) return { px, lines };
  }
  let cut = text;
  while (cut && measureAt(`${cut}…`, smallest) > box.width) cut = cut.slice(0, -1).trimEnd();
  return { px: smallest, lines: [cut === text ? text : `${cut}…`] };
}

/** The part of a photo that fills a box without stretching. */
export function coverCrop(photo: Size, box: Size): { x: number; y: number; width: number; height: number } {
  const scale = Math.max(box.width / photo.width, box.height / photo.height);
  const width = box.width / scale;
  const height = box.height / scale;
  return { x: (photo.width - width) / 2, y: (photo.height - height) / 2, width, height };
}

function drawText(g: CanvasRenderingContext2D, text: string, font: string, colour: string, box: Size & { x: number; y: number }, largest: number, smallest: number) {
  const at = (px: number) => `600 ${px}px ${font}`;
  const { px, lines } = fitText(text, box, largest, smallest, (s, size) => {
    g.font = at(size);
    return g.measureText(s).width;
  });
  g.font = at(px);
  g.fillStyle = colour;
  g.textBaseline = "middle";
  const top = box.y + (box.height - lines.length * px * 1.15) / 2;
  lines.forEach((line, i) => g.fillText(line, box.x, top + (i + 0.5) * px * 1.15));
}

/** Draws one size. Twice the pixels keeps it sharp on phones; the site shows it at its booked size. */
export function drawAdvert(canvas: HTMLCanvasElement, size: Size, words: { name: string; headline: string }, themeName: AdvertTheme, photo: ImageBitmap | null, font: string): void {
  const { width: w, height: h } = size;
  canvas.width = w * 2;
  canvas.height = h * 2;
  const g = canvas.getContext("2d");
  if (!g) return;
  g.scale(2, 2);
  const theme = advertThemes[themeName];
  g.fillStyle = theme.background;
  g.fillRect(0, 0, w, h);
  const wide = w / h > 2;
  // Wide banners put the photo at the left; the others put it on top.
  const picture = !photo ? null : wide ? { width: Math.round(Math.min(h * 2, w * 0.28)), height: h } : { width: w, height: Math.round(h * 0.52) };
  if (photo && picture) {
    const crop = coverCrop(photo, picture);
    g.imageSmoothingQuality = "high";
    g.drawImage(photo, crop.x, crop.y, crop.width, crop.height, 0, 0, picture.width, picture.height);
  }
  const pad = wide ? Math.round(h * 0.14) + 4 : 16;
  if (wide) {
    const x = (picture?.width ?? 0) + pad * 1.5;
    const room = w - x - pad;
    drawText(g, words.headline, font, theme.text, { x, y: pad * 0.6, width: room, height: h * 0.6 - pad * 0.6 }, h * 0.4, 10);
    drawText(g, words.name, font, theme.accent, { x, y: h * 0.62, width: room, height: h * 0.3 }, h * 0.24, 9);
  } else {
    const y = (picture?.height ?? 0) + pad * 0.75;
    const room = h - y - pad * 0.75;
    drawText(g, words.headline, font, theme.text, { x: pad, y, width: w - pad * 2, height: room * 0.7 }, 40, 13);
    drawText(g, words.name, font, theme.accent, { x: pad, y: y + room * 0.74, width: w - pad * 2, height: room * 0.26 }, 19, 11);
  }
}

/** The site's heading font, loaded before drawing so the advert matches what the preview shows. */
export async function advertFont(): Promise<string> {
  const family = getComputedStyle(document.body).getPropertyValue("--font-fredoka").trim() || "system-ui, sans-serif";
  await document.fonts?.load(`600 20px ${family}`).catch(() => undefined);
  return family;
}

/** Opens a photo, or null when it can't be read. Drawing it again leaves behind its location and other hidden details. */
export async function openPhoto(file: File | null): Promise<ImageBitmap | null> {
  if (!file || file.size > 40 * 1024 * 1024) return null;
  return createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
}

export interface AdvertBusiness {
  id: string;
  name: string;
  /** Where the advert leads: the business's own website, or its page here. */
  link: string;
}

/** Draws, stores and sends in the advert. Anything half-made is cleared up, so trying again starts clean. */
export async function sendAdvert(supabase: SupabaseClient, bucket: string, business: AdvertBusiness, choice: AdvertChoice, spaces: AdvertSpace[]): Promise<{ error: unknown }> {
  const standard = standardSpaces(spaces);
  const first = choice.space ? standard.find((s) => s.code === choice.space) : standard[0];
  if (!first) return { error: new Error("no advert space") };
  const headline = choice.headline.trim();
  const { data, error } = await supabase.from("advertising_campaigns").insert({
    organisation_id: business.id, name: headline, placement_code: first.code, automatic: true, any_space: !choice.space,
    // The database sets the dates of an automatic advert; these only satisfy the columns.
    starts_at: new Date().toISOString(), ends_at: new Date(Date.now() + 86400000).toISOString(),
  }).select("id").single();
  if (error || !data) return { error };
  const id = (data as { id: string }).id;
  const stored: string[] = [];
  try {
    const font = await advertFont();
    const photo = await openPhoto(choice.photo);
    const rows = [];
    for (const size of advertSizes(spaces, choice.space)) {
      const canvas = document.createElement("canvas");
      drawAdvert(canvas, size, { name: business.name, headline }, choice.theme, photo, font);
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.9));
      if (!blob) throw new Error("image");
      const path = `${business.id}/${id}-${crypto.randomUUID()}.jpg`;
      const upload = await supabase.storage.from(bucket).upload(path, blob, { contentType: "image/jpeg", upsert: false });
      if (upload.error) throw upload.error;
      stored.push(path);
      rows.push({ campaign_id: id, image_path: path, ...size, alt_text: `${headline} – ${business.name}`.slice(0, 200), destination_url: business.link });
    }
    photo?.close();
    const ads = await supabase.from("advertisements").insert(rows);
    if (ads.error) throw ads.error;
    const sent = await supabase.rpc("campaign_submit", { p_campaign: id });
    if (sent.error) throw sent.error;
    return { error: null };
  } catch (err) {
    if (stored.length) await supabase.storage.from(bucket).remove(stored);
    await supabase.from("advertising_campaigns").delete().eq("id", id);
    return { error: err };
  }
}

/** What an advert is doing, in more detail than its status. */
export function advertState(c: { status: string; ready_at: string | null; waiting_since: string | null; starts_at: string }, now = Date.now()): string {
  if (c.status === "draft" && c.ready_at) return "ready";
  if (c.status === "approved" && c.waiting_since) return "waiting";
  if (c.status === "approved") return Date.parse(c.starts_at) > now ? "scheduled" : "running";
  return c.status;
}


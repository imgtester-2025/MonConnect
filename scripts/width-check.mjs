// Opens every page of the built site at phone widths, signed in as an administrator (the fullest header),
// and fails if anything runs off the right-hand edge of the screen or the admin menu can't be scrolled to its end. Supabase is stubbed, so no real data is used.
// Usage: NEXT_PUBLIC_SUPABASE_URL=http://supabase.invalid NEXT_PUBLIC_SUPABASE_ANON_KEY=width-check-only-not-a-key NEXT_PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA npm run build
//        npm run test:width        (uses installed Chrome; set CHROME_PATH for another Chromium)
import { readFile, readdir } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { chromium } from "playwright-core";

const root = new URL("../out/", import.meta.url).pathname;
const views = [
  { width: 320 },
  { width: 360 },
  // Android's larger text setting.
  { width: 360, fontSize: "130%" },
];
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".woff2": "font/woff2" };

const server = createServer(async (req, res) => {
  let path = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  if (path.endsWith("/")) path += "index.html";
  try {
    const body = await readFile(join(root, path));
    res.setHeader("content-type", types[extname(path)] ?? "application/octet-stream");
    res.end(body);
  } catch {
    res.statusCode = 404;
    res.end();
  }
});
await new Promise((resolve) => server.listen(0, resolve));
const origin = `http://localhost:${server.address().port}`;

const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const user = { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", role: "authenticated", email: "width-check@example.test", factors: [], app_metadata: {}, user_metadata: {} };
const expires = Math.floor(Date.now() / 1000) + 86400;
const claims = { sub: user.id, role: "authenticated", aud: "authenticated", aal: "aal2", amr: [{ method: "totp", timestamp: 1 }], exp: expires };
const session = JSON.stringify({
  access_token: `${encode({ alg: "HS256", typ: "JWT" })}.${encode(claims)}.c3R1Yg`,
  refresh_token: "stub", token_type: "bearer", expires_in: 86400, expires_at: expires, user,
});

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };

const totals = { visits: 12345, views: 67890 };
const busy = (...values) => values.map((value) => ({ value, total: 12345 }));
const visitors = {
  generated_at: new Date().toISOString(), today: "2026-12-26", since: "2026-12-26T00:00:00Z", now: 12345,
  now_pages: busy("home", "account"), periods: { today: totals, yesterday: totals, week: totals, month: totals },
  chart: Array.from({ length: 24 }, (_, i) => ({ at: String(i).padStart(2, "0"), ...totals })),
  breakdown: { page: busy("founding-business", "account"), source: busy("direct", "social"), country: busy("GB", "VC", "unknown"), device: busy("computer"), language: busy("en") },
};

const longClick = (extra) => ({ total: 12345, type_en: null, type_cy: null, place_type: null, slug: null, place_id: null, ...extra });
const linkClicks = () => ({
  since: "2026-12-30", total: 12345, kinds: { website: 12345, booking: 12345, advert: 12345 },
  types: [{ name_en: "Attractions and activities", name_cy: "Atyniadau a gweithgareddau", place_type: null, total: 12345, listed: 123 }],
  businesses: [longClick({ name: longName, slug: "prawf", type_en: "Retail", type_cy: "Manwerthu" })],
});

const longName = "Siop Prawf Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch";
const listing = { id: "1", name: longName, category_id: null, source: "fsa", hold: null, slug: "prawf", website: `https://${longName.replaceAll(" ", "-").toLowerCase()}.example`, address: "1 High Street, Llangefni, LL77 7AA", locality: null, now: null };
const listings = {
  counts: { ready: 12345, changed: 1, gone: 1, held: 1, listed: 1, left_out: 1, removed: 1 },
  schedule: { available: true, enabled: true, days: 7, last_check: null, problems: longName.replaceAll(" ", "") },
  requests: [{ id: "1", reason: "owner", hidden: false, created_at: "2026-12-26T00:00:00Z", name: longName, slug: "prawf" }],
  total: 12345, rows: [listing],
};

const socialLinks = { value: {
  facebook: "https://www.facebook.com/example", instagram: "https://www.instagram.com/example", x: "https://x.com/example",
  linkedin: "https://www.linkedin.com/example", tiktok: "https://www.tiktok.com/@example", youtube: "https://www.youtube.com/@example",
} };

// Names as long as an administrator can make them.
const longest = "Llanfairpwllgwyngyllgogerychwyrndrobwlll";
const menu = { entries: [{ page: "travel", en: longest, cy: longest }, { group: "added", en: longest, cy: longest, items: [{ page: "jobs", en: longest, cy: longest }] }] };

const alerts = {
  enabled: true, email: `${"a".repeat(60)}@example.test`, scheduling_available: true, waiting: 12345, last_sent_at: "2026-12-26T00:00:00Z",
  last_error: `Resend 403: ${longName.replaceAll(" ", "")}`, last_error_at: "2026-12-26T00:00:00Z",
};

const booking = {
  id: "1", name: longName, address: "1 High Street, Llangefni", postcode: "LL77 7AA", website: listing.website, booking_url: null, mode: "auto", status: "review",
  last_result: "unsure", candidates: [`https://booking.example/${longName.replaceAll(" ", "-").toLowerCase()}`], checked_at: "2026-12-26T00:00:00Z",
};

const cost = { kind: "paid", en: "Adult £12.50, family £41.00, under 5s free", cy: "Oedolyn £12.50, teulu £41.00, am ddim dan 5", url: "https://example.org/", checked: "2026-12-26" };
const spot = {
  slug: "prawf", area: "heart", kind: "gem", type: "attraction", name_en: longName, name_cy: longName, why_en: "A place to test with.", why_cy: "Lle i brofi.", lat: 53.26, lon: -4.31,
  destination: null, entry: cost, parking: cost, toilets: "seasonal", dogs: "seasonal", note_en: "Steep steps.", note_cy: "Grisiau serth.", source_name: longName, source_url: "https://example.org/", place_id: "1",
};
const spotRow = {
  ...spot, id: "1", status: "waiting", due: true, entry: "paid", entry_en: cost.en, entry_cy: cost.cy, entry_url: cost.url, entry_until: null, entry_checked: cost.checked,
  parking: "paid", parking_en: cost.en, parking_cy: cost.cy, parking_url: cost.url, parking_until: null, parking_checked: cost.checked,
};

const signup = { id: "1", display_name: longName, email: `${"a".repeat(60)}@example.test`, locality_en: "Llangefni", locality_cy: "Llangefni", created_at: "2026-12-26T00:00:00Z" };
const codeOnly = { ...signup, id: "2", by_email: true };

const themes = [
  { id: "christmas", yearly: false, start_day: "12-01", end_day: "01-06", shown_until: null, link_url: null },
  { id: "menai-bridge", yearly: false, start_day: "01-26", end_day: "01-31", shown_until: null, link_url: null },
  { id: "monuts-valentines", yearly: false, start_day: "02-08", end_day: "02-14", shown_until: null, link_url: null },
  { id: "monuts", yearly: false, start_day: "02-01", end_day: "02-22", shown_until: null, link_url: listing.website },
];
const welcome = {
  enabled: true, due_total: 12345, done_total: 12345, wording: { subject_en: longName, body_en: longName, subject_cy: longName, body_cy: longName },
  due: [{ id: "1", display_name: longName, created_at: "2026-12-26T00:00:00Z", written_at: "2026-12-26T00:00:00Z" }],
  done: [{ id: "2", display_name: longName, outcome: "sent", created_at: "2026-12-26T00:00:00Z", read: true }],
};

const discountCode = {
  code: "MON-1A2B3C4D", percent_off: 100, applies_to: "advertising", duration: "repeating", duration_months: 12, max_redemptions: 12345, times_redeemed: 12344,
  expires_at: "2026-12-26T00:00:00Z", active: true, origin: "genuine", stripe_promotion_code_id: null, organisation: { name: longName },
};

const feedbackMessage = { id: "1", kind: "problem", message: `${longName} ${listing.website}`, name: longName, email: `${longName.replace(/\W/g, "")}@example.test`, locale: "en", status: "new", created_at: "2026-12-26T00:00:00Z" };
const outcome = { id: "1", said_en: longName, did_en: longName, said_cy: null, did_cy: null, done_on: "2026-12-26", published: true };

const poster = { path: "00000000-0000-0000-0000-000000000002/00000000-0000-0000-0000-000000000003.jpg", credit: longName };
const event = {
  id: "00000000-0000-0000-0000-000000000002", title_en: longName, title_cy: longName, category: "music", starts_at: "2027-01-08T19:00:00Z", occ_start: "2027-01-08T19:00:00Z", occ_end: null,
  all_day: false, recurrence: "none", venue_name: longName, community: null, status: "scheduled", is_free: false, price_text: null, featured: true, source_name: longName, origin: "genuine", poster,
};
const posterRow = { id: "1", event_id: event.id, storage_path: poster.path, permission_note: longName, credit: longName, event: { ...event, moderation: "published" } };

const magazine = {
  instagram_url: `https://www.instagram.com/${longName.replaceAll(" ", "")}`, buy_url: listing.website, price_pence: 12345, email: `${"a".repeat(60)}@example.test`, wording: { en: { buyTitle: longName, aboutTitle: longName, strapline: longName, instagram: longName, past: longName } }, about_en: longName, about_cy: longName, photo_path: null,
  editions: [{ id: "1", volume: 200, year: 2027, status: "coming", due_month: "2099-09-01", cover_path: null }, { id: "2", volume: 199, year: 2026, status: "sold_out", due_month: null, cover_path: poster.path }],
  stockists: [{ id: "1", name: longName, place: longName, url: listing.website }],
};

function stub(url, wantsOneRow) {
  if (url.pathname === "/rest/v1/rpc/shop_products") return [{ id: "1", name: longName, price_text: longName, image_path: null, origin: "genuine", shop: { slug: "prawf", name: longName }, locality: null }];
  if (url.pathname === "/rest/v1/rpc/events_list") return [event];
  if (url.pathname === "/rest/v1/rpc/magazine_page") return magazine;
  if (url.pathname === "/rest/v1/magazine") return magazine;
  if (url.pathname === "/rest/v1/magazine_editions") return magazine.editions;
  if (url.pathname === "/rest/v1/magazine_stockists") return magazine.stockists;
  if (url.pathname === "/rest/v1/feature_flags" && !wantsOneRow) return [{ key: "module.islander", enabled: true, description: "The Islander magazine" }];
  if (url.pathname === "/rest/v1/event_posters") return [posterRow];
  if (url.pathname === "/rest/v1/event_picture_requests") return [{ ...posterRow, created_at: "2027-01-01T00:00:00Z" }];
  if (url.pathname === "/rest/v1/events" && !wantsOneRow) return [event];
  if (url.pathname === "/rest/v1/site_settings" && url.searchParams.get("key")?.includes("social.links")) return wantsOneRow ? socialLinks : [{ key: "social.links", ...socialLinks }, { key: "menu.main", value: menu }];
  if (url.pathname === "/rest/v1/site_settings" && url.searchParams.get("key") === "eq.menu.main") return wantsOneRow ? { value: menu } : [{ value: menu }];
  if (url.pathname === "/auth/v1/user") return user;
  if (url.pathname === "/rest/v1/user_roles") return [{ role: "member" }, { role: "admin" }];
  if (url.pathname === "/rest/v1/profiles" && wantsOneRow) return { id: user.id, display_name: "Member" };
  if (url.pathname === "/rest/v1/rpc/is_main_admin") return true;
  if (url.pathname === "/rest/v1/rpc/admin_visitor_statistics") return visitors;
  if (url.pathname === "/rest/v1/rpc/admin_link_clicks") return linkClicks();
  if (url.pathname === "/rest/v1/rpc/admin_alerts") return alerts;
  if (url.pathname === "/functions/v1/moderation-alerts") return { configured: true };
  if (url.pathname === "/rest/v1/rpc/admin_signups") return { total: 12345, unconfirmed: 12345, rows: [signup, codeOnly] };
  if (url.pathname === "/rest/v1/rpc/admin_welcome") return welcome;
  if (url.pathname === "/rest/v1/promo_codes" && !wantsOneRow) return [discountCode];
  if (url.pathname === "/rest/v1/feedback") return [feedbackMessage];
  if (url.pathname === "/rest/v1/feedback_outcomes") return [outcome];
  if (url.pathname === "/functions/v1/bridge-status") return { status: "live", checked_at: "2026-12-30T08:00:00Z", alerts: [{ ref: "1", text_en: `Speed limit 30 mph : ${longName}`, text_cy: null, link_en: "https://example.test/", link_cy: null, updated_at: "2026-12-29T20:52:00Z" }], roads: [{ ref: "2", text_en: `A55 : ${longName}`, text_cy: null, link_en: "https://example.test/", link_cy: null, updated_at: "2026-12-29T20:52:00Z" }] };
  if (url.pathname === "/functions/v1/feedback") return { configured: false };
  if (url.pathname === "/rest/v1/signup_approvals") return wantsOneRow ? { state: "waiting" } : [{ state: "waiting" }];
  if (url.pathname === "/rest/v1/rpc/admin_listings") return listings;
  if (url.pathname === "/rest/v1/rpc/admin_bookings_list") return [booking];
  if (url.pathname === "/rest/v1/rpc/explore_spots_list") return [spot];
  if (url.pathname === "/rest/v1/rpc/admin_explore_spots") return [spotRow];
  if (url.pathname === "/rest/v1/site_themes") return themes;
  if (url.pathname.startsWith("/rest/v1/rpc/") || wantsOneRow) return null;
  if (url.pathname.startsWith("/rest/v1/")) return [];
  return undefined;
}

/** The open admin menu scrolled to its end: names its last page if that is still below the screen. */
function menuCutOff() {
  const menu = document.querySelector("[data-admin-menu-list]");
  if (!menu) return [];
  menu.scrollTop = menu.scrollHeight;
  const last = [...menu.querySelectorAll("a")].at(-1);
  return last.getBoundingClientRect().bottom > window.innerHeight ? [`the admin menu can't be scrolled down to "${last.textContent.trim()}"`] : [];
}

/** What sticks out past the screen, leaving out anything inside a box that scrolls or clips on its own. */
function overflowing() {
  const edge = window.screen.width + 1;
  const past = (el) => el.getBoundingClientRect().right > edge;
  const contained = (el) => {
    for (let box = el.parentElement; box && box !== document.body; box = box.parentElement) {
      if (getComputedStyle(box).overflowX !== "visible" && !past(box)) return true;
    }
    return false;
  };
  const found = [...document.body.querySelectorAll("*")]
    .filter((el) => el.getBoundingClientRect().width > 1 && past(el) && ![...el.children].some(past) && !contained(el))
    .map((el) => `<${el.tagName.toLowerCase()} class="${el.getAttribute("class") ?? ""}"> ${(el.textContent ?? "").trim().slice(0, 40)}`);
  if (!found.length && document.documentElement.scrollWidth > edge) found.push(`page is ${document.documentElement.scrollWidth}px wide`);
  return [...new Set(found)].slice(0, 5);
}

const pages = (await readdir(root, { recursive: true }))
  .filter((file) => /^(en|cy)\/(.*\/)?index\.html$/.test(file))
  .map((file) => `/${file.replace(/index\.html$/, "")}`)
  .sort();
if (pages.length < 100) throw new Error(`Only ${pages.length} pages in out/. Build the site first.`);

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" });
const problems = [];
let signedIn = 0;

async function open(view) {
  const size = { width: view.width, height: 740 };
  const context = await browser.newContext({ viewport: size, screen: size, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  context.setDefaultTimeout(10000);
  await context.addInitScript(([value, fontSize]) => {
    // supabase-js names its storage key after the first part of the project's host.
    localStorage.setItem("sb-supabase-auth-token", value);
    if (fontSize) document.addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = fontSize; });
  }, [session, view.fontSize]);
  await context.route((url) => url.origin !== origin, (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const body = stub(new URL(request.url()), request.headers().accept?.includes("pgrst.object"));
    return body === undefined ? route.abort() : route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify(body) });
  });
  return context.newPage();
}

async function check(page, view, path) {
  const where = `${path} at ${view.width}px${view.fontSize ? ` with ${view.fontSize} text` : ""}`;
  try {
    await page.goto(origin + path);
    // The messages button shows only once the signed-in header is up.
    await page.locator("[data-messages-link]").waitFor();
    signedIn += 1;
    await page.waitForTimeout(100);
    const found = new Set(await page.evaluate(overflowing));
    // Clicked from the page's own script, so a menu button that is off the screen is reported, not waited for.
    const menu = page.locator("header button[aria-controls], [data-admin-menu]").first();
    await menu.evaluate((button) => button.click());
    for (const item of [...await page.evaluate(overflowing), ...await page.evaluate(menuCutOff)]) found.add(item);
    // Long admin pages show one part at a time: open each in turn.
    const parts = await page.locator("[data-admin-tool]").evaluateAll((links) => links.map((link) => link.dataset.adminTool));
    if (parts.length) await menu.evaluate((button) => button.click());
    for (const part of parts) {
      await page.locator(`[data-admin-tool="${part}"]`).evaluate((link) => link.click());
      await page.locator(`[data-admin-tools="${part}"]`).waitFor();
      await page.locator("[data-magazine-wording] details").evaluateAll((all) => all.forEach((d) => { d.open = true; }));
      await page.waitForTimeout(100);
      for (const item of await page.evaluate(overflowing)) found.add(`${part}: ${item}`);
    }
    for (const item of found) problems.push(`${where}: ${item}`);
  } catch (error) {
    problems.push(`${where}: ${error.message.split("\n")[0]}`);
  }
}

for (const view of views) {
  const queue = [...pages];
  await Promise.all(Array.from({ length: 4 }, async () => {
    const page = await open(view);
    // A fault in the header or footer shows on every page: a sample is enough.
    for (let path = queue.shift(); path && problems.length < 40; path = queue.shift()) await check(page, view, path);
    await page.context().close();
  }));
}
await browser.close();
server.close();

console.log(`Checked ${signedIn} of ${pages.length * views.length} views (${pages.length} pages at ${views.length} phone sizes).`);
if (problems.length) {
  console.error(`${problems.length} things run off the screen:\n${problems.join("\n")}`);
  process.exit(1);
}
console.log("Everything fits.");

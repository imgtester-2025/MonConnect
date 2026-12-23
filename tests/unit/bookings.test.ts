import { describe, expect, it } from "vitest";
import {
  checkPlace, isProviderUrl, isPublicAddress, nameOnSite, postcodeOnSite, providerUrls, robotsAllow, takesBookings,
  type BookingPlace, type GetPage,
} from "../../supabase/functions/_shared/bookings";

const place = (over: Partial<BookingPlace> = {}): BookingPlace =>
  ({ id: "1", name: "The Harbour Lantern", postcode: "LL59 5AB", website: "https://lantern.example.com/", booking_url: null, matched: null, ...over });
const pages = (map: Record<string, string>, read: string[] = []): GetPage => async (url) => {
  read.push(url);
  return url in map ? { status: "ok", url, html: map[url] } : { status: "unreachable" };
};
const address = "<p>Harbour Lantern, 1 Quay, LL59 5AB</p>";
const resdiary = "https://booking.resdiary.com/widget/Standard/HarbourLantern/123";

describe("booking pages", () => {
  it("recognises table booking services, not vouchers, rooms or takeaway orders", () => {
    expect(isProviderUrl(resdiary)).toBe(true);
    expect(isProviderUrl("https://www.sevenrooms.com/explore/lantern/reservations/create/search")).toBe(true);
    expect(isProviderUrl("https://www.resdiary.com/restaurant/lantern")).toBe(true);
    expect(isProviderUrl("https://vouchers.resdiary.com/Lantern")).toBe(false);
    expect(isProviderUrl("https://booking.eu.guestline.app/X/availability?hotel=Y")).toBe(false);
    expect(isProviderUrl("https://order.toasttab.com/online/lantern")).toBe(false);
    expect(isProviderUrl("https://resdiary.com.evil.example/widget/Standard/Lantern/1")).toBe(false);
  });
  it("reads escaped links and treats tracking parameters as the same venue", () => {
    expect(providerUrls(`{"u":"https:\\/\\/booking.resdiary.com\\/widget\\/Standard\\/HarbourLantern\\/123"} <a href="${resdiary}?utm=1&amp;x=2">`)).toHaveLength(1);
  });
  it("tells a table form from a contact or room form", () => {
    expect(takesBookings('<form><input type="date" name="d"><select name="guests"></select></form>')).toBe(true);
    expect(takesBookings('<form><input name="email"><textarea name="message"></textarea></form>')).toBe(false);
    expect(takesBookings('<form>Check room availability<input type="date"><select name="guests"></select></form>')).toBe(false);
  });
  it("matches names and postcodes however they are written", () => {
    expect(nameOnSite("The Oyster Catcher", "Welcome to The Oystercatcher")).toBe(true);
    expect(nameOnSite("Ocean's Edge Restaurant", "Ocean’s Edge")).toBe(true);
    expect(nameOnSite("The Harbour Lantern", "Slot games and lottery")).toBe(false);
    expect(postcodeOnSite("LL59 5AB", "Quay, ll595ab")).toBe(true);
    expect(postcodeOnSite("LL59 5AB", "Quay, LL59 5AD")).toBe(false);
  });
});

describe("robots and addresses", () => {
  it("follows robots.txt, longest rule first", () => {
    expect(robotsAllow("User-agent: *\nDisallow: /", "/")).toBe(false);
    expect(robotsAllow("User-agent: *\nDisallow:", "/x")).toBe(true);
    expect(robotsAllow("User-agent: *\nDisallow: /private\nAllow: /private/menu", "/private/menu")).toBe(true);
    expect(robotsAllow("User-agent: OtherBot\nDisallow: /\n\nUser-agent: *\nAllow: /", "/")).toBe(true);
    expect(robotsAllow("User-agent: MonConnect\nDisallow: /\n\nUser-agent: *\nAllow: /", "/")).toBe(false);
    expect(robotsAllow("User-agent: a\nUser-agent: *\nDisallow: /*.pdf$", "/menu.pdf")).toBe(false);
  });
  it("only opens ordinary public addresses", () => {
    expect(isPublicAddress("https://lantern.example.com/book")).toBe(true);
    for (const bad of ["http://localhost/", "http://127.0.0.1/", "http://169.254.169.254/x", "http://[::1]/", "https://a.internal/", "https://x.example.com:8443/", "file:///etc/passwd"]) {
      expect(isPublicAddress(bad), bad).toBe(false);
    }
  });
});

describe("checking a place", () => {
  const home = "https://lantern.example.com/";
  it("prefers the business's own booking page once its postcode is confirmed", async () => {
    const read: string[] = [];
    const r = await checkPlace(place(), pages({
      [home]: `${address}<a href="/book-a-table">Book a table</a>`, [`${home}book-a-table`]: `<iframe src="${resdiary}"></iframe>`,
    }, read));
    expect(r).toMatchObject({ result: "found", url: `${home}book-a-table`, matched: "postcode" });
    expect(read.every((u) => u.startsWith(home))).toBe(true); // never the booking service
  });
  it("uses the booking service when the site links straight to it", async () => {
    expect(await checkPlace(place(), pages({ [home]: `${address}<a href="${resdiary}">Reserve</a>` }))).toMatchObject({ result: "found", url: resdiary });
  });
  it("finds a booking form on a one-page site", async () => {
    const form = '<form><input type="date" name="d"><select name="guests"></select></form>';
    expect(await checkPlace(place(), pages({ [home]: `${address}${form}` }))).toMatchObject({ result: "found", url: home });
  });
  it("finds the postcode on the contact page", async () => {
    const r = await checkPlace(place(), pages({ [home]: `Harbour Lantern <a href="${resdiary}">Book</a><a href="/contact">Contact us</a>`, [`${home}contact`]: address }));
    expect(r.result).toBe("found");
  });
  it("does not trust a site without this place's postcode", async () => {
    const r = await checkPlace(place(), pages({ [home]: `Harbour Lantern, Cornwall <a href="${resdiary}">Book</a>` }));
    expect(r).toMatchObject({ result: "unsure", candidates: [resdiary] });
  });
  it("does not choose between two venues", async () => {
    const r = await checkPlace(place(), pages({ [home]: `${address}<a href="${resdiary}">A</a><a href="https://booking.resdiary.com/widget/Standard/Other/9">B</a>` }));
    expect(r.result).toBe("unsure");
    expect(r.candidates).toHaveLength(2);
  });
  it("sees that a booking page only gives a telephone number", async () => {
    const r = await checkPlace(place(), pages({ [home]: `${address}<a href="/book-a-table">Book a table</a>`, [`${home}book-a-table`]: "Call 01248 000000 to book" }));
    expect(r.result).toBe("none");
  });
  it("ignores room bookings", async () => {
    const r = await checkPlace(place(), pages({ [home]: `${address}<a href="/rooms">Book a room</a><a href="https://portal.freetobook.com/reservations?w_id=1">Book</a>` }));
    expect(r.result).toBe("none");
  });
  it("keeps a known link while the site points to it, and reports it gone when it doesn't", async () => {
    const known = place({ booking_url: `${home}?modal=booking`, matched: "hand" });
    expect(await checkPlace(known, pages({ [home]: `Harbour Lantern <a href="/?modal=booking#">Book now</a>`, [`${home}?modal=booking`]: "x", [`${home}?modal=booking#`]: "x" }))).toMatchObject({ result: "found", url: `${home}?modal=booking` });
    expect((await checkPlace(known, pages({ [home]: "Harbour Lantern" }))).result).toBe("none");
  });
  it("hides the link at once when the site has been taken over", async () => {
    const games = pages({ [home]: `harbour lantern slot games <a href="${resdiary}">Book</a>` });
    expect((await checkPlace(place({ booking_url: resdiary, matched: "postcode" }), games)).result).toBe("changed");
    expect((await checkPlace(place({ booking_url: resdiary, matched: "hand" }), pages({ [home]: "Online slots" }))).result).toBe("changed");
  });
  it("passes on a site that is down or asks robots to stay out", async () => {
    expect((await checkPlace(place(), pages({}))).result).toBe("unreachable");
    expect((await checkPlace(place(), async () => ({ status: "blocked" }))).result).toBe("blocked");
  });
});

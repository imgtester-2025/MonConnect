import { describe, expect, it } from "vitest";
import { categoryFromOsm, chunk, cleanPostcode, cleanWebsite, fromFsa, fromOsm, mergeSources, overpassQuery } from "../../supabase/functions/_shared/prospects";

describe("prospect import mapping", () => {
  it("maps OpenStreetMap tags to niches", () => {
    expect(categoryFromOsm({ amenity: "fast_food" })).toBe("takeaways");
    expect(categoryFromOsm({ amenity: "pub" })).toBe("pubs-bars");
    expect(categoryFromOsm({ craft: "plumber" })).toBe("plumbers");
    expect(categoryFromOsm({ craft: "something_rare" })).toBe("trades");
    expect(categoryFromOsm({ shop: "hairdresser" })).toBe("hair-beauty");
    expect(categoryFromOsm({ shop: "gift" })).toBe("retail");
    expect(categoryFromOsm({ tourism: "guest_house" })).toBe("accommodation");
    expect(categoryFromOsm({ tourism: "museum" })).toBe("attractions");
    expect(categoryFromOsm({ shop: "vacant" })).toBeNull();
    expect(categoryFromOsm({ office: "government" })).toBeNull();
    expect(categoryFromOsm({ highway: "bus_stop" })).toBeNull();
  });

  it("builds a row from an OpenStreetMap element and skips unnamed or disused places", () => {
    const row = fromOsm({
      type: "way", id: 42, center: { lat: 53.25, lon: -4.31 },
      tags: { name: " Siop  Test ", shop: "gift", "addr:housenumber": "3", "addr:street": "Stryd Fawr", "addr:city": "Llangefni",
              "addr:postcode": "ll777aa", phone: "01248 000000;07700 900000", website: "example.com", email: "not-an-email" },
    });
    expect(row).toMatchObject({
      source: "openstreetmap", source_ref: "way/42", name: "Siop Test", category: "retail", lat: 53.25, lon: -4.31,
      address: "3 Stryd Fawr, Llangefni", postcode: "LL77 7AA", telephone: "01248 000000", website: "https://example.com", email: null,
    });
    expect(fromOsm({ type: "node", id: 1, tags: { shop: "gift" } })).toBeNull();
    expect(fromOsm({ type: "node", id: 2, tags: { name: "Old Shop", shop: "gift", disused: "yes" } })).toBeNull();
  });

  it("builds a row from a Food Standards Agency record and leaves out schools and care homes", () => {
    const row = fromFsa({ FHRSID: 123, BusinessName: "Chippy Prawf", BusinessType: "Takeaway/sandwich shop", AddressLine1: "1 High St",
                          AddressLine3: "Holyhead", PostCode: "LL65 1AA", geocode: { latitude: "53.31", longitude: "-4.63" } });
    expect(row).toMatchObject({ source: "fsa", source_ref: "123", category: "takeaways", address: "1 High St, Holyhead", lat: 53.31, lon: -4.63 });
    expect(fromFsa({ FHRSID: 5, BusinessName: "Ysgol", BusinessType: "School/college/university" })).toBeNull();
    expect(fromFsa({ FHRSID: 6, BusinessName: "No geo", BusinessType: "Pub/bar/nightclub", geocode: null })?.lat).toBeNull();
  });

  it("cleans websites and postcodes", () => {
    expect(cleanWebsite("http://a.cymru/x")).toBe("http://a.cymru/x");
    expect(cleanWebsite("www.example.co.uk")).toBe("https://www.example.co.uk");
    expect(cleanWebsite("javascript:alert(1)")).toBeNull();
    expect(cleanPostcode(" ll58 8aa ")).toBe("LL58 8AA");
    expect(cleanPostcode("Anglesey")).toBeNull();
  });

  it("drops Food Standards Agency duplicates of OpenStreetMap businesses", () => {
    const base = { category: "takeaways", lat: null, lon: null, address: null, telephone: null, website: null, email: null };
    const osm = [{ ...base, source: "openstreetmap" as const, source_ref: "node/1", name: "Fish & Chips Bach", postcode: "LL65 1AA" }];
    const fsa = [
      { ...base, source: "fsa" as const, source_ref: "1", name: "FISH AND CHIPS BACH", postcode: "LL65 1AA" },
      { ...base, source: "fsa" as const, source_ref: "2", name: "Another Café", postcode: "LL65 1AA" },
    ];
    expect(mergeSources(osm, fsa).map((r) => r.source_ref)).toEqual(["node/1", "2"]);
  });

  it("queries only inside the Anglesey boundary and chunks uploads", () => {
    expect(overpassQuery()).toContain('area["ISO3166-2"="GB-AGY"]');
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
});

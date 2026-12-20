import { describe, expect, it } from "vitest";
import {
  chunk, cleanPostcode, cleanWebsite, datamapUrl, fromDatamap, fromFsa, fromOsm, mergeBeachAwards, tidyName,
  type FsaEstablishment,
} from "../../supabase/functions/_shared/places";
import { directionsLink, distanceLabel, hygieneTone, placeName } from "../../src/lib/places";

const fsa = (o: Partial<FsaEstablishment> = {}): FsaEstablishment => ({
  FHRSID: 123, BusinessName: "THE BULL INN", BusinessType: "Pub/bar/nightclub", AddressLine1: "High Street", AddressLine2: "Llangefni",
  AddressLine3: "Isle of Anglesey", PostCode: "ll777lr", RatingValue: "5", RatingDate: "2025-06-01T00:00:00",
  geocode: { latitude: "53.256", longitude: "-4.311" }, ...o,
} as FsaEstablishment);

describe("tidying", () => {
  it("title-cases names written in capitals and keeps mixed case", () => {
    expect(tidyName("THE BULL INN")).toBe("The Bull Inn");
    expect(tidyName("CAFFI Y FELIN")).toBe("Caffi y Felin");
    expect(tidyName("McDonald's")).toBe("McDonald's");
  });
  it("formats postcodes and rejects nonsense", () => {
    expect(cleanPostcode("ll777lr")).toBe("LL77 7LR");
    expect(cleanPostcode("LL58 8AA")).toBe("LL58 8AA");
    expect(cleanPostcode("not a postcode")).toBeNull();
  });
  it("adds https to bare websites and rejects broken ones", () => {
    expect(cleanWebsite("example.co.uk")).toBe("https://example.co.uk/");
    expect(cleanWebsite("http://example.org/menu")).toBe("http://example.org/menu");
    expect(cleanWebsite("localhost")).toBeNull();
    expect(cleanWebsite("")).toBeNull();
  });
  it("splits into batches", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
});

describe("Food Standards Agency", () => {
  it("maps a pub with its rating, address and link", () => {
    const row = fromFsa(fsa())!;
    expect(row).toMatchObject({
      source_ref: "123", kind: "eat_drink", type: "pub", name: "The Bull Inn", address: "High Street, Llangefni", postcode: "LL77 7LR",
      lat: 53.256, lon: -4.311, hygiene_rating: "5", hygiene_rating_date: "2025-06-01", source_url: "https://ratings.food.gov.uk/business/123",
    });
  });
  it("leaves the business name out of the address", () => {
    expect(fromFsa(fsa({ AddressLine1: "The Bull Inn", AddressLine2: "Church Street" }))!.address).toBe("Church Street");
  });
  it("tells cafés from restaurants and takeaways by name", () => {
    expect(fromFsa(fsa({ BusinessType: "Restaurant/Cafe/Canteen", BusinessName: "Harbour Cafe" }))!.type).toBe("cafe");
    expect(fromFsa(fsa({ BusinessType: "Restaurant/Cafe/Canteen", BusinessName: "Sea Shanty Bistro" }))!.type).toBe("restaurant");
    expect(fromFsa(fsa({ BusinessType: "Takeaway/sandwich shop", BusinessName: "Golden Dragon" }))!.type).toBe("takeaway");
  });
  it("leaves out canteens, other business types, mobile caterers and rows without a location", () => {
    expect(fromFsa(fsa({ BusinessType: "Restaurant/Cafe/Canteen", BusinessName: "Ysgol Gyfun Canteen" }))).toBeNull();
    expect(fromFsa(fsa({ BusinessType: "Retailers - other" }))).toBeNull();
    expect(fromFsa(fsa({ BusinessType: "Mobile caterer" }))).toBeNull();
    expect(fromFsa(fsa({ geocode: { latitude: null, longitude: null } as unknown as FsaEstablishment["geocode"] }))).toBeNull();
  });
  it("keeps only real rating values", () => {
    expect(fromFsa(fsa({ RatingValue: "AwaitingInspection" }))!.hygiene_rating).toBe("AwaitingInspection");
    expect(fromFsa(fsa({ RatingValue: "Pass" }))!.hygiene_rating).toBeNull();
  });
});

describe("DataMapWales", () => {
  it("asks for Anglesey only, in latitude and longitude", () => {
    const url = new URL(datamapUrl("cadw"));
    expect(url.searchParams.get("typeName") ?? url.searchParams.get("typeNames")).toBe("geonode:cadw_guardianshipmonuments");
    expect(url.toString()).toContain("53.12");
  });
  it("maps Cadw monuments to castles or historic sites", () => {
    const castle = fromDatamap("cadw", { geometry: { type: "Point", coordinates: [-4.0906, 53.2647] },
      properties: { name: "Beaumaris Castle", name_cy: "Castell Biwmares", site_type: "Castle", sm_number: "AN001", paidstatus: "Paid" } })!;
    expect(castle).toMatchObject({ source_ref: "cadw/AN001", type: "castle", name_cy: "Castell Biwmares", lat: 53.2647, lon: -4.0906 });
    expect(castle.details).toMatchObject({ free: false, managed_by: "Cadw" });
    const cromlech = fromDatamap("cadw", { geometry: { type: "Point", coordinates: [-4.3, 53.2] },
      properties: { name: "Bryn Celli Ddu", site_type: "Prehistoric", sm_number: "AN010", paidstatus: "Free" } })!;
    expect(cromlech).toMatchObject({ type: "historic_site" });
    expect(cromlech.details).toMatchObject({ free: true });
  });
  it("maps reserves with a shape and keeps the shape for the database", () => {
    const ring = [[-4.3, 53.2], [-4.29, 53.2], [-4.29, 53.21], [-4.3, 53.2]];
    const nnr = fromDatamap("nnr", { geometry: { type: "MultiPolygon", coordinates: [[ring]] }, properties: { NNR_Name: "CORS GOCH", NNR_Code: "1" } })!;
    expect(nnr).toMatchObject({ source_ref: "nnr/1", type: "nature_reserve", name: "Cors Goch" });
    expect(nnr.area).toBeTruthy();
    expect(nnr.lat).toBeGreaterThan(53.2);
  });
  it("merges a beach award into the bathing beach of the same name", () => {
    const bathing = fromDatamap("bathing", { geometry: { type: "Point", coordinates: [-4.4, 53.2] }, properties: { BW_NAME: "SILVER BAY", BW_ID: "9" } })!;
    const award = fromDatamap("awards", { geometry: { type: "Point", coordinates: [-4.4, 53.2] },
      properties: { name_en: "Silver Bay", enw_cy: "Traeth Arian", award_en: "Seaside Award", gwobr_cy: "Gwobr Glan Môr" } })!;
    const other = fromDatamap("awards", { geometry: { type: "Point", coordinates: [-4.5, 53.3] }, properties: { name_en: "Porth Dafarch" } })!;
    const merged = mergeBeachAwards([bathing, award, other]);
    expect(merged).toHaveLength(2);
    expect(merged[0]).toMatchObject({ source_ref: "bathing/9", name_cy: "Traeth Arian" });
    expect(merged[0].details).toMatchObject({ designated_bathing_water: true, award_en: "Seaside Award" });
  });
});

describe("OpenStreetMap", () => {
  it("maps a café with facilities, cuisine, hours and contact", () => {
    const row = fromOsm({ type: "node", id: 42, lat: 53.3, lon: -4.4, tags: {
      amenity: "cafe", name: "Caffi'r Traeth", "name:cy": "Caffi'r Traeth", cuisine: "coffee_shop;Cake", wheelchair: "yes", dog: "leashed",
      "diet:vegan": "limited", opening_hours: "Mo-Su 09:00-17:00", website: "caffi.example.com", "addr:postcode": "LL65 2AB",
    } })!;
    expect(row).toMatchObject({
      source_ref: "node/42", kind: "eat_drink", type: "cafe", cuisine: ["coffee_shop", "cake"], opening_hours: "Mo-Su 09:00-17:00",
      website: "https://caffi.example.com/", postcode: "LL65 2AB", source_url: "https://www.openstreetmap.org/node/42",
    });
    expect(row.facilities).toEqual({ wheelchair: true, dogs: true, vegan: true });
  });
  it("uses the centre of ways and maps places to visit", () => {
    const row = fromOsm({ type: "way", id: 7, center: { lat: 53.31, lon: -4.68 }, tags: { natural: "beach", name: "Porth Dafarch", fee: "no" } })!;
    expect(row).toMatchObject({ kind: "visit", type: "beach", lat: 53.31 });
    expect(row.facilities).toEqual({ free_entry: true });
    expect(fromOsm({ type: "node", id: 8, lat: 1, lon: 1, tags: { man_made: "lighthouse", name: "South Stack" } })!.type).toBe("historic_site");
  });
  it("leaves out unnamed, private, disused and unknown places", () => {
    expect(fromOsm({ type: "node", id: 1, lat: 1, lon: 1, tags: { amenity: "cafe" } })).toBeNull();
    expect(fromOsm({ type: "node", id: 2, lat: 1, lon: 1, tags: { amenity: "pub", name: "Old Pub", disused: "yes" } })).toBeNull();
    expect(fromOsm({ type: "node", id: 3, lat: 1, lon: 1, tags: { leisure: "garden", name: "My Garden", access: "private" } })).toBeNull();
    expect(fromOsm({ type: "node", id: 4, lat: 1, lon: 1, tags: { shop: "bakery", name: "Bakery" } })).toBeNull();
  });
});

describe("page helpers", () => {
  it("prefers the Welsh name in Welsh", () => {
    expect(placeName({ name: "Beaumaris Castle", name_cy: "Castell Biwmares" }, "cy")).toBe("Castell Biwmares");
    expect(placeName({ name: "Beaumaris Castle", name_cy: null }, "cy")).toBe("Beaumaris Castle");
  });
  it("labels distances and builds directions links", () => {
    const t = { metres: "{distance} m", km: "{distance} km" };
    expect(distanceLabel(240, t)).toBe("240 m");
    expect(distanceLabel(1530, t)).toBe("1.5 km");
    expect(directionsLink(53.26, -4.09)).toContain("53.26");
  });
  it("colours hygiene ratings", () => {
    expect(hygieneTone("5")).not.toBe(hygieneTone("1"));
  });
});

import { describe, expect, it } from "vitest";
import { holdFsa, holdOsm, looksLikeAHome, namesAPerson, offIsland } from "../../supabase/functions/_shared/listings";
import { fromFsa } from "../../supabase/functions/_shared/prospects";

const at = (name: string, address: string | null = "1 High Street, Llangefni", postcode: string | null = "LL77 7AA") => ({ name, address, postcode });

describe("which businesses may be offered for the directory", () => {
  it("notices names that say who runs the business", () => {
    for (const n of ["Karen's Cuts", "Karen’s Kakes", "Cegin Catrin", "E Williams", "J. R. Jones", "J M Butchers", "Mr Jones Plumbing", "Siân Hair", "Sergio's"]) {
      expect(namesAPerson(n), n).toBe(true);
    }
    for (const n of ["Siop Prawf", "Y Caban", "St David Stores", "Bay Cafe", "Domino's Pizza", "Mona Stores", "B&M", "R&F Travel Retail"]) {
      expect(namesAPerson(n), n).toBe(false);
    }
  });

  it("notices addresses that look like a home, but not business parks", () => {
    expect(looksLikeAHome("24 Maes Cynfor, Cemaes")).toBe(true);
    expect(looksLikeAHome("5 Fictional Close, Valley")).toBe(true);
    expect(looksLikeAHome("2 Bryn Cefni Industrial Park, Llangefni")).toBe(false);
    expect(looksLikeAHome("16 High Street, Llangefni")).toBe(false);
    expect(looksLikeAHome(null)).toBe(false);
  });

  it("keeps to Anglesey postcodes", () => {
    expect(offIsland("LL57 4AE")).toBe(true);
    expect(offIsland("CH1 1AA")).toBe(true);
    expect(offIsland("LL58 8AA")).toBe(false);
    expect(offIsland("LL78 7AA")).toBe(false);
    expect(offIsland(null)).toBe(false);
  });

  it("holds back trades, taxis, B&Bs and sights from OpenStreetMap", () => {
    expect(holdOsm({ craft: "plumber" }, at("Island Plumbing"))).toBe("home");
    expect(holdOsm({ craft: "plumber" }, at("Island Plumbing Ltd"))).toBeNull();
    expect(holdOsm({ amenity: "taxi" }, at("Island Cabs"))).toBe("home");
    expect(holdOsm({ tourism: "guest_house" }, at("Sea View"))).toBe("home");
    expect(holdOsm({ tourism: "hotel" }, at("Sea View Hotel"))).toBeNull();
    expect(holdOsm({ tourism: "attraction" }, at("Old Burial Chamber"))).toBe("not_business");
    expect(holdOsm({ tourism: "attraction", website: "https://example.com" }, at("Fun Farm"))).toBeNull();
    expect(holdOsm({ shop: "hairdresser" }, at("Hair by Sarah"))).toBe("person");
    expect(holdOsm({ amenity: "pub" }, at("The George"))).toBeNull();
    expect(holdOsm({ shop: "gift" }, at("Siop Prawf", null, null))).toBeNull();
  });

  it("holds back home kitchens, boats and mobile caterers from the food ratings", () => {
    expect(holdFsa("Mobile caterer", at("Burger Van"))).toBe("home");
    expect(holdFsa("Other catering premises", at("Cake Kitchen"))).toBe("home");
    expect(holdFsa("Farmers/growers", at("Boat BS1"))).toBe("home");
    expect(holdFsa("Manufacturers/packers", at("Jam Makers", "Ty Newydd, Dulas"))).toBe("home");
    expect(holdFsa("Manufacturers/packers", at("Jam Makers", "Unit 3, Gaerwen Industrial Estate"))).toBeNull();
    expect(holdFsa("Hotel/bed & breakfast/guest house", at("Sea View B&B"))).toBe("home");
    expect(holdFsa("Hotel/bed & breakfast/guest house", at("Sea View Hotel"))).toBeNull();
    expect(holdFsa("Retailers - other", at("Sweet Treats", "Ty Newydd, Llanrhyddlad"))).toBe("home");
    expect(holdFsa("Retailers - other", at("Sweet Treats"))).toBeNull();
    expect(holdFsa("Pub/bar/nightclub", at("Owain Glyndwr"))).toBeNull();
    expect(holdFsa("Restaurant/Cafe/Canteen", at("Prawf Power Station"))).toBe("not_business");
  });

  it("tidies food rating addresses and carries the reason with the business", () => {
    const row = fromFsa({ FHRSID: 1, BusinessName: "Siop Prawf", BusinessType: "Mobile caterer", AddressLine1: "Siop Prawf", AddressLine2: "1 High Street",
                          AddressLine3: "Llangefni", AddressLine4: "Isle Of Anglesey", PostCode: "LL77 7AA" });
    expect(row).toMatchObject({ address: "1 High Street, Llangefni", hold: "home" });
  });
});

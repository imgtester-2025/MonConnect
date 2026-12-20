import { describe, expect, it } from "vitest";
import { cleanScores, criterionLabel, distributionShares, starShape } from "../../src/lib/reviews";

describe("review helpers", () => {
  it("draws no stars at all when there are no reviews", () => {
    expect(starShape(null)).toBeNull();
  });
  it("rounds averages to half stars", () => {
    expect(starShape(4.2)).toEqual(["full", "full", "full", "full", "empty"]);
    expect(starShape(3.3)).toEqual(["full", "full", "full", "half", "empty"]);
    expect(starShape(5)).toEqual(["full", "full", "full", "full", "full"]);
  });
  it("works out the distribution bars, with zero shares when there are no reviews", () => {
    const d = distributionShares({ count: 4, distribution: { 1: 0, 2: 1, 3: 0, 4: 1, 5: 2 } });
    expect(d[0]).toEqual({ stars: 5, count: 2, share: 50 });
    expect(d.find((x) => x.stars === 2)?.share).toBe(25);
    expect(distributionShares({ count: 0, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } }).every((x) => x.share === 0)).toBe(true);
  });
  it("sends only rated, known criteria", () => {
    expect(cleanScores({ food: 5, service: "", value: 9, mood: 4 }, ["food", "service", "value"])).toEqual({ food: 5 });
  });
  it("uses Welsh labels when there are any", () => {
    const c = { criteria_set: "restaurant", key: "food", label_en: "Food", label_cy: "Bwyd", sort: 1 };
    expect(criterionLabel(c, "cy")).toBe("Bwyd");
    expect(criterionLabel({ ...c, label_cy: null }, "cy")).toBe("Food");
  });
});

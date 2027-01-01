import { describe, expect, it } from "vitest";
import { addColumn, cleanTable, nameColumns, newDraft, removeColumn, setCell, swap, tableLimits, tableProblem, TICK } from "@/lib/business/price-tables";

describe("package tables", () => {
  it("keeps one cell for every package when packages are added, named or removed", () => {
    let d = setCell(newDraft("Price"), 0, 2, "£95");
    d = nameColumns(d, ["Bronze", "Silver", "Gold", "Platinum"]);
    expect(d.columns).toEqual(["Bronze", "Silver", "Gold", "Platinum"]);
    expect(d.rows[0].cells).toEqual(["", "", "£95", ""]);
    d = removeColumn(d, 0);
    expect(d.columns).toEqual(["Silver", "Gold", "Platinum"]);
    expect(d.rows.map((r) => r.cells)).toEqual([["", "£95", ""], ["", "", ""], ["", "", ""]]);
    for (let n = 0; n < 9; n += 1) d = addColumn(d);
    expect(d.columns).toHaveLength(tableLimits.columns);
    expect(d.rows.every((r) => r.cells.length === tableLimits.columns)).toBe(true);
  });

  it("drops empty rows and treats a typed dash as not included", () => {
    let d = nameColumns(newDraft("Price"), [" A ", "B", "C"]);
    d = setCell(setCell(d, 0, 0, " - "), 0, 1, TICK);
    expect(cleanTable(d)).toEqual({ title: null, note: null, columns: ["A", "B", "C"], rows: [{ label: "Price", strong: true, cells: ["", TICK, ""] }] });
  });

  it("says what is missing", () => {
    const d = newDraft("Price");
    expect(tableProblem(cleanTable(d))).toBe("columns");
    const named = nameColumns(d, ["A", "B", "C"]);
    expect(tableProblem(cleanTable(named))).toBeNull();
    expect(tableProblem(cleanTable(setCell(named, 1, 0, TICK)))).toBe("labels");
    expect(tableProblem(cleanTable({ ...named, rows: [] }))).toBe("rows");
  });

  it("moves a row one place and stops at the ends", () => {
    expect(swap([1, 2, 3], 1, -1)).toEqual([2, 1, 3]);
    expect(swap([1, 2, 3], 2, 1)).toEqual([1, 2, 3]);
  });
});

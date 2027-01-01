/** Package tables on business pages. Limits mirror app.price_table_ok in the database. */
export const TICK = "✓";
export const tableLimits = { tables: 6, columns: 6, rows: 40, title: 80, column: 40, label: 120, cell: 80, note: 600 } as const;

export interface TableRow {
  label: string;
  strong: boolean;
  /** One for each column: a tick, the business's own words, or "" for not included. */
  cells: string[];
}

export interface PriceTable {
  title: string | null;
  columns: string[];
  rows: TableRow[];
  note: string | null;
}

export type SavedTable = PriceTable & { id: string; position: number };
export const tableColumns = "id, title, columns, rows, note, position";

export type TableDraft = { title: string; columns: string[]; rows: TableRow[]; note: string };

export const emptyRow = (columns: number): TableRow => ({ label: "", strong: false, cells: Array<string>(columns).fill("") });

export function newDraft(priceLabel: string): TableDraft {
  return { title: "", columns: ["", "", ""], rows: [{ ...emptyRow(3), label: priceLabel, strong: true }, emptyRow(3), emptyRow(3)], note: "" };
}

export function draftFrom(t: PriceTable): TableDraft {
  return { title: t.title ?? "", columns: t.columns, rows: t.rows, note: t.note ?? "" };
}

export function addColumn(d: TableDraft, name = ""): TableDraft {
  if (d.columns.length >= tableLimits.columns) return d;
  return { ...d, columns: [...d.columns, name], rows: d.rows.map((r) => ({ ...r, cells: [...r.cells, ""] })) };
}

export function removeColumn(d: TableDraft, at: number): TableDraft {
  const without = <T,>(list: T[]) => list.filter((_, i) => i !== at);
  return { ...d, columns: without(d.columns), rows: d.rows.map((r) => ({ ...r, cells: without(r.cells) })) };
}

/** Names the packages in one go, adding columns where there are too few. Nothing filled in is lost. */
export function nameColumns(d: TableDraft, names: string[]): TableDraft {
  let next = d;
  while (next.columns.length < names.length) next = addColumn(next);
  return { ...next, columns: next.columns.map((c, i) => names[i] ?? c) };
}

export function setCell(d: TableDraft, row: number, column: number, value: string): TableDraft {
  return { ...d, rows: d.rows.map((r, i) => (i === row ? { ...r, cells: r.cells.map((c, j) => (j === column ? value : c)) } : r)) };
}

/** Swaps two neighbours, or returns the same list at either end. */
export function swap<T>(list: T[], at: number, by: 1 | -1): T[] {
  const to = at + by;
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  [next[at], next[to]] = [next[to], next[at]];
  return next;
}

/** A dash typed by hand means the same as leaving the box empty. */
const cleanCell = (c: string) => (/^[-–—]$/.test(c.trim()) ? "" : c.trim());

/** What is saved: trimmed, with rows nobody filled in dropped. */
export function cleanTable(d: TableDraft): PriceTable {
  return {
    title: d.title.trim() || null,
    columns: d.columns.map((c) => c.trim()),
    rows: d.rows.map((r) => ({ label: r.label.trim(), strong: r.strong, cells: r.cells.map(cleanCell) })).filter((r) => r.label || r.cells.some(Boolean)),
    note: d.note.trim() || null,
  };
}

export type TableProblem = "columns" | "rows" | "labels";
export function tableProblem(t: PriceTable): TableProblem | null {
  if (t.columns.length === 0 || t.columns.some((c) => !c)) return "columns";
  if (t.rows.length === 0) return "rows";
  return t.rows.some((r) => !r.label) ? "labels" : null;
}

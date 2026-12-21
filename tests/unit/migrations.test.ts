import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Supabase loads pg-safeupdate for API requests: DELETE and UPDATE without a WHERE clause are
// refused there, though local PostgreSQL allows them. Every such statement needs a WHERE
// (use "where true" when the whole table is meant).
const dir = join(__dirname, "../../supabase/migrations");
// Older definitions already replaced by 20261220001400_safe_update_fixes.sql.
const superseded = new Set([
  "20261220000300_demo_interest.sql:delete from demo_data_registry;",
  "20261220000400_marketplace.sql:delete from demo_data_registry;",
  "20261220000510_discount_codes.sql:delete from demo_data_registry;",
  "20261220000520_charity_transparency.sql:delete from demo_data_registry;",
  "20261220000800_news_events.sql:update app.feed_schedule set enabled = true",
  "20261220000800_news_events.sql:update app.feed_schedule set enabled = false",
]);

describe("migrations", () => {
  it("never DELETE or UPDATE without a WHERE clause", () => {
    const found: string[] = [];
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      const sql = readFileSync(join(dir, file), "utf8").replace(/--[^\n]*/g, "");
      for (const m of sql.matchAll(/\b(update\s+(?:only\s+)?[a-z_."]+\s+set\b|delete\s+from\s+[a-z_."]+)[\s\S]*?;/gi)) {
        if (/\bwhere\b/i.test(m[0])) continue;
        const text = m[0].replace(/\s+/g, " ");
        if ([...superseded].some((s) => s.startsWith(`${file}:`) && text.startsWith(s.slice(file.length + 1)))) continue;
        found.push(`${file}: ${text.slice(0, 80)}`);
      }
    }
    expect(found).toEqual([]);
  });
});

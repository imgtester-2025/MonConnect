import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { filesByBucket } from "@/lib/admin/member-deletion";
import { cy } from "@/lib/i18n/cy";
import { en } from "@/lib/i18n/en";

describe("deleting a member", () => {
  it("groups files by bucket, in batches", () => {
    const files = [{ bucket: "radio", name: "a" }, { bucket: "listing-images", name: "b" }, { bucket: "radio", name: "c" }, { bucket: "radio", name: "d" }];
    expect(filesByBucket(files, 2)).toEqual([
      { bucket: "radio", names: ["a", "c"] }, { bucket: "radio", names: ["d"] }, { bucket: "listing-images", names: ["b"] },
    ]);
    expect(filesByBucket([])).toEqual([]);
  });

  it("explains every reason the database can give for refusing", () => {
    const sql = readFileSync(join(__dirname, "../../supabase/migrations/20261228003000_delete_member.sql"), "utf8");
    const reasons = [...sql.matchAll(/then '([a-z_]+)' end/g)].map((m) => m[1]).sort();
    expect(reasons.length).toBeGreaterThan(5);
    for (const t of [en, cy]) expect(Object.keys(t.admin.members.remove.blocks).sort()).toEqual(reasons);
  });

  it("explains every reason for not removing a business", () => {
    const sql = readFileSync(join(__dirname, "../../supabase/migrations/20261229001000_remove_business.sql"), "utf8");
    const reasons = [...sql.matchAll(/then '([a-z_]+)' end/g)].map((m) => m[1]).sort();
    expect(reasons).toHaveLength(4);
    for (const t of [en, cy]) expect(Object.keys(t.business.removal.blocks).sort()).toEqual(reasons);
  });
});

/** Why an account can't be deleted yet, as `app.member_deletion_blocks` names them. */
export type DeletionBlock = "self" | "main_admin" | "staff" | "only_owner" | "subscription" | "paid_card" | "open_reports";

/** What `admin_member_deletion` says would go with an account. */
export interface MemberDeletion {
  blocks: DeletionBlock[];
  businesses: string[];
  posts: number;
  reviews: number;
  messages: number;
  files: { bucket: string; name: string }[];
}

/** Storage removes files one bucket at a time, and up to 1,000 in a request. */
export function filesByBucket(files: MemberDeletion["files"], size = 1000): { bucket: string; names: string[] }[] {
  const names = new Map<string, string[]>();
  for (const f of files) names.set(f.bucket, [...(names.get(f.bucket) ?? []), f.name]);
  return [...names].flatMap(([bucket, all]) =>
    Array.from({ length: Math.ceil(all.length / size) }, (_, i) => ({ bucket, names: all.slice(i * size, (i + 1) * size) })));
}

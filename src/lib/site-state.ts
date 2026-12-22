import type { LaunchStage } from "@/lib/admin/access";

/** Members can join once the site is live, except in private beta. */
export function signUpsOpen(stage: LaunchStage | null): boolean {
  return stage === "soft_launch" || stage === "public_live";
}

/** Whether a build for this stage lets search engines in (mirrored in scripts/site-state.mjs). */
export function searchVisible(stage: LaunchStage | null): boolean {
  return stage === "public_live";
}

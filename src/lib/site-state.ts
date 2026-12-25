import type { LaunchStage } from "@/lib/admin/access";

/** Anyone can join from soft launch onwards. In private beta an account needs an invitation. */
export function signUpsOpen(stage: LaunchStage | null): boolean {
  return stage === "soft_launch" || stage === "public_live";
}

/** Only people with an invitation link can join; anyone can look around. */
export function invitationOnly(stage: LaunchStage | null): boolean {
  return stage === "private_beta";
}

/** Whether a build for this stage lets search engines in (mirrored in scripts/site-state.mjs). */
export function searchVisible(stage: LaunchStage | null): boolean {
  return stage === "public_live";
}

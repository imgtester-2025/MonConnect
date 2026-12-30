import { asksNotToBeCounted, VISIT_OPT_OUT_KEY } from "@/lib/visits";

/** Whether this visitor has asked not to be counted. */
export function optedOut(): boolean {
  let choice: string | null = null;
  try {
    choice = window.localStorage.getItem(VISIT_OPT_OUT_KEY);
  } catch {
    // Storage is blocked, so there is no saved choice.
  }
  return asksNotToBeCounted(navigator, choice);
}

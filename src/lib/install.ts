// Pure helpers for the "add to home screen" prompt, kept separate so they can be unit tested.

export const INSTALL_DISMISSED_KEY = "mc-app-dismissed";
export const INSTALL_VIEWS_KEY = "mc-app-views";
/** After "Not now", the prompt stays away this long. */
export const INSTALL_SNOOZE_DAYS = 30;
/** The prompt waits until someone has looked at a few pages, so it never greets a first visit. */
export const INSTALL_MIN_VIEWS = 3;

/** Pages where a prompt would get in the way: signing in, payments, admin, the shop scanner and the defibrillator map. */
export function promptSuppressedOn(pathname: string): boolean {
  return /\/(account|admin|pass|app|offline|defibrillators)\//.test(pathname);
}

export function isIos(userAgent: string, maxTouchPoints = 0): boolean {
  // iPadOS reports itself as a Mac, so a Mac with a touch screen is an iPad.
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

/** Only Safari can add to the home screen on older iPhones, so other iOS browsers get no prompt. */
export function isIosSafari(userAgent: string, maxTouchPoints = 0): boolean {
  return isIos(userAgent, maxTouchPoints) && /Safari/.test(userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(userAgent);
}

export function shouldOfferInstall(opts: { views: number; dismissedAt: number | null; now: number }): boolean {
  if (opts.views < INSTALL_MIN_VIEWS) return false;
  if (opts.dismissedAt === null) return true;
  return opts.now - opts.dismissedAt > INSTALL_SNOOZE_DAYS * 24 * 60 * 60 * 1000;
}

/** Splits a "step one|step two" dictionary string into a list. */
export function steps(text: string): string[] {
  return text.split("|").map((s) => s.trim()).filter(Boolean);
}

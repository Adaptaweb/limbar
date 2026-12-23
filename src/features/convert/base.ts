import { baseForRegion } from "./rates";

/*
 * Base currency. Until one is picked (under the Crypto widget's versions), the region of the WebView's language
 * (navigator.language, e.g. "en-GB" → GBP) decides.
 */

export function regionBase(): string {
  try {
    return baseForRegion(new Intl.Locale(navigator.language || "en-US").maximize().region ?? "");
  } catch {
    return "EUR";
  }
}

export function effectiveBase(stored: string): string {
  return stored || regionBase();
}

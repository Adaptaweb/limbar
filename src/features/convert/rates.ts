/*
 * Exchange rates and the base currency they are asked for in: the Converter, the calculator and the bar's Exchange rate and Crypto
 * widgets share them. Prices come from CoinGecko for coins and the central banks' reference rates for currencies. Pure, so node tests it.
 */

export interface Rates {
  base: string;
  /** Price of one coin in `base`. */
  crypto: Record<string, number>;
  /** Units of a currency per one `base`. */
  fx: Record<string, number>;
  /** The day each rate in `fx` is from ("2026-10-31"): the banks behind them publish on different days. */
  dates?: Record<string, string>;
  failed: string[];
}

/** Base currencies offered (supported by both price sources). */
export const BASES = ["EUR", "USD", "GBP", "CHF", "JPY", "CAD", "AUD", "SEK", "NOK", "DKK", "PLN", "CZK"] as const;

const regionBase: Record<string, string> = {
  US: "USD", GB: "GBP", CH: "CHF", LI: "CHF", JP: "JPY", CA: "CAD", AU: "AUD", SE: "SEK", NO: "NOK", DK: "DKK", PL: "PLN", CZ: "CZK",
};

/** Default base currency for a region code ("GB" → GBP); the euro otherwise. */
export function baseForRegion(region: string): string {
  return regionBase[region.toUpperCase()] ?? "EUR";
}

export function toBase(amount: number, currency: string, rates: Rates): number | null {
  const c = currency.toUpperCase();
  if (c === rates.base) return amount;
  const r = rates.fx[c];
  return r > 0 ? amount / r : null;
}

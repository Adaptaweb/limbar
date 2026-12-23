import { invoke } from "@tauri-apps/api/core";
import { isNative } from "./native";
import type { Rates } from "../features/convert/rates";

/*
 * Bridge to the exchange rates and the crypto widget's prices (src-tauri/src/rates.rs). In the browser it returns samples.
 */

export function fetchRates(base: string, crypto: string[], fiats: string[]): Promise<Rates> {
  return isNative ? invoke<Rates>("rates_fetch", { base, crypto, fiats }) : Promise.resolve(mockRates(base));
}

/**
 * One coin for the bar's crypto widget over its range (rates.rs `CoinDay`): its price in the base, its change over the range in
 * percent, its line, oldest first, and how many of its last points the bar draws.
 */
export interface CoinDay {
  price: number;
  change: number | null;
  line: number[];
  day: number;
}

/** One coin by its symbol in `base` over the widget's `range` (rates.rs `rates_coin`, the notch's only); null for a coin CoinGecko does not know. */
export function fetchCoin(base: string, symbol: string, range: string): Promise<CoinDay | null> {
  return isNative ? invoke<CoinDay | null>("rates_coin", { base, symbol, range }) : Promise.resolve(mockCoin(base, symbol, range));
}

/**
 * One stock, fund or index for the bar's crypto widget over its range (rates.rs `StockDay`): its price in its own `currency`, its
 * change over the range in percent, its line, oldest first, of which the bar draws the last `day` points, and its name.
 */
export interface StockDay {
  price: number;
  currency: string;
  change: number | null;
  line: number[];
  /** When each point of `line` is, in Unix seconds. */
  times: number[];
  day: number;
  name: string | null;
}

/** One stock by its Yahoo Finance symbol over the widget's `range` (rates.rs `rates_stock`, the notch's only); null for a symbol Yahoo does not know. */
export function fetchStock(symbol: string, range: string): Promise<StockDay | null> {
  return isNative ? invoke<StockDay | null>("rates_stock", { symbol, range }) : Promise.resolve(mockStock(symbol, range));
}

// ---------- Browser samples ----------

/** Units per 1 EUR. */
const eur: Record<string, number> = { EUR: 1, USD: 1.17, GBP: 0.86, CHF: 0.93, JPY: 176, CAD: 1.6, AUD: 1.78, SEK: 11, NOK: 11.6, DKK: 7.46, PLN: 4.25, CZK: 24.4 };
const coinsEur: Record<string, number> = { BTC: 58_200, ETH: 2_140, SOL: 142 };

function mockRates(base: string): Rates {
  const b = eur[base] ?? 1;
  return {
    base,
    crypto: Object.fromEntries(Object.entries(coinsEur).map(([k, v]) => [k, v * b])),
    fx: Object.fromEntries(Object.entries(eur).map(([k, v]) => [k, v / b])),
    dates: Object.fromEntries(Object.keys(eur).map((k) => [k, "2026-10-30"])),
    failed: [],
  };
}

/** A week of hourly prices climbing in waves to the sample's price, up 1.8 % on the day; the others CoinGecko would not know. */
function mockCoin(base: string, symbol: string, range: string): CoinDay | null {
  const eurPrice = coinsEur[symbol];
  if (!eurPrice) return null;
  const price = eurPrice * (eur[base] ?? 1);
  const line = Array.from({ length: 168 }, (_, i) => price * (1 - (0.04 * (167 - i)) / 167 + 0.006 * Math.sin((i - 167) / 7)));
  return { price, change: 1.8, line, day: range === "1d" ? 25 : line.length };
}

/** In the browser: five sessions of 26 quarter hours ending at a fixed price, a gentle climb; "X" stands for a symbol nobody knows. */
function mockStock(symbol: string, range: string): StockDay | null {
  if (symbol === "X") return null;
  const line = Array.from({ length: 130 }, (_, i) => 350 * (1 + (0.02 * i) / 129 + 0.004 * Math.sin(i / 5)));
  // 26 quarter hours a day from 9:30, the last session today.
  const open = new Date();
  open.setHours(9, 30, 0, 0);
  const times = line.map((_, i) => Math.floor(open.getTime() / 1000) - (4 - Math.floor(i / 26)) * 86_400 + (i % 26) * 900);
  return { price: line[129], currency: "USD", change: 0.43, line, times, day: range === "1d" ? 26 : line.length, name: `${symbol} Inc.` };
}

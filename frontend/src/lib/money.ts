import type { Shop } from "./types";

/**
 * All amounts cross the wire as integer minor units. The shop's currency
 * settings decide how they render, so nothing here is hard-coded to dollars.
 */
export function formatMoney(minor: number, shop: Pick<Shop, "currency_symbol" | "currency_decimals">): string {
  const factor = 10 ** shop.currency_decimals;
  const value = Math.abs(minor) / factor;
  const sign = minor < 0 ? "-" : "";
  return `${sign}${shop.currency_symbol}${value.toLocaleString(undefined, {
    minimumFractionDigits: shop.currency_decimals,
    maximumFractionDigits: shop.currency_decimals,
  })}`;
}

/** Parse what a person typed ("12.50") into minor units. */
export function toMinor(input: string, decimals: number): number | null {
  if (input.trim() === "") return null;
  const value = Number(input);
  if (!Number.isFinite(value)) return null;
  return Math.round(value * 10 ** decimals);
}

/** Render minor units into a plain number string suitable for an <input>. */
export function toMajorInput(minor: number, decimals: number): string {
  return (minor / 10 ** decimals).toFixed(decimals);
}

export function taxRateLabel(bp: number): string {
  return `${(bp / 100).toFixed(2).replace(/\.?0+$/, "")}%`;
}

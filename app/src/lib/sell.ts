import { getMeta, setMeta } from "./db";

/** Splits cards into ones worth listing for sale and bulk, by price each. Cards with no price are bulk. */
export function sellSort<T>(items: T[], priceEach: (t: T) => number | null | undefined, threshold: number) {
  const list: T[] = [], bulk: T[] = [];
  let listTotal = 0, bulkTotal = 0;
  for (const it of items) {
    const p = priceEach(it) ?? 0;
    if (p >= threshold) { list.push(it); listTotal += p; }
    else { bulk.push(it); bulkTotal += p; }
  }
  return { list, bulk, listTotal, bulkTotal };
}

export const SELL_THRESHOLDS = [0.5, 1, 2, 5, 10];
export const DEFAULT_SELL_THRESHOLD = 1;

export async function loadSellThreshold(): Promise<number> {
  const v = Number(await getMeta("sellThreshold"));
  return SELL_THRESHOLDS.includes(v) ? v : DEFAULT_SELL_THRESHOLD;
}

export async function saveSellThreshold(v: number) {
  await setMeta("sellThreshold", String(v));
}

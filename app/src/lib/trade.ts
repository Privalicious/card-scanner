import type { PriceData } from "./db";

export type TradeSide = "give" | "get";

export interface TradeItem {
  key: string;
  pid: number;
  finish: string;
  condition: string;
  qty: number;
  /** The collection row a card you give comes from */
  fromRow?: number;
}

/**
 * Value of each side of a trade. "market" uses TCGplayer's market price
 * (falling back to the lowest listing); "low" uses the lowest listing
 * (falling back to market). Cards with no price count as $0 and are counted.
 */
export function tradeTotals(
  trade: { give: TradeItem[]; get: TradeItem[] },
  prices: Map<number, PriceData>,
  basis: "market" | "low",
): { give: number; get: number; missing: number; each: Map<string, number | null> } {
  const each = new Map<string, number | null>();
  let missing = 0;
  const sum = (items: TradeItem[]) =>
    items.reduce((total, it) => {
      const p = prices.get(it.pid)?.[it.finish];
      const v = p ? (basis === "market" ? p[1] ?? p[0] : p[0] ?? p[1]) : null;
      each.set(it.key, v ?? null);
      if (v == null) {
        missing += 1;
        return total;
      }
      return total + v * it.qty;
    }, 0);
  const give = sum(trade.give);
  const get = sum(trade.get);
  return { give: round(give), get: round(get), missing, each };
}

const round = (n: number) => Math.round(n * 100) / 100;

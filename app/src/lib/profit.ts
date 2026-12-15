/** Paid versus worth now, over the cards whose purchase price you entered. */
export interface Profit {
  /** Copies with a price paid */
  copies: number;
  paid: number;
  worth: number;
  gain: number;
}

export function profitOf<R extends { qty: number; paid?: number | null }>(rows: R[], priceNow: (r: R) => number | null | undefined): Profit {
  let copies = 0, paid = 0, worth = 0;
  for (const r of rows) {
    if (r.paid == null) continue;
    copies += r.qty;
    paid += r.paid * r.qty;
    worth += (priceNow(r) ?? 0) * r.qty;
  }
  return { copies, paid, worth, gain: worth - paid };
}

/** "12.50", "$12.50", "12,50" -> 12.5; blank -> null; anything else -> undefined (not a price). */
export function parsePrice(text: string): number | null | undefined {
  const t = text.trim().replace(/^\$/, "").replace(",", ".");
  if (!t) return null;
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return undefined;
  return Math.round(parseFloat(t) * 100) / 100;
}

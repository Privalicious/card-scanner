import { pickFinish, priceOf, rarityLabel, rarityRank } from "./cards";
import type { CardRecord, PriceData } from "./db";

export type SortKey = "number" | "high" | "low" | "name" | "gainers" | "losers";
export type Show = "all" | "owned" | "missing";

export interface Filters {
  sort: SortKey;
  /** Empty = every rarity */
  rarities: string[];
  min: number | null;
  max: number | null;
  /** Show and filter by foil prices */
  foil: boolean;
  show: Show;
  /** Magic: W U B R G, C = colourless, M = multicolour. Empty = any */
  colors: string[];
  /** Magic main types. Empty = any */
  types: string[];
}

export const DEFAULT_FILTERS: Filters = { sort: "number", rarities: [], min: null, max: null, foil: false, show: "all", colors: [], types: [] };

export const SORT_LABELS: Record<SortKey, string> = {
  number: "Collector number",
  name: "Name A to Z",
  high: "Price: high to low",
  low: "Price: low to high",
  gainers: "Biggest gainers",
  losers: "Biggest drops",
};

/** Short versions for the sort button. */
export const SORT_SHORT: Record<SortKey, string> = {
  number: "Sort: number", name: "Sort: name", high: "Price ↓", low: "Price ↑", gainers: "Gainers", losers: "Drops",
};

/** How many filters differ from the defaults (sort not counted). */
export function activeCount(f: Filters): number {
  return (
    (f.rarities.length ? 1 : 0) + (f.min != null || f.max != null ? 1 : 0) + (f.foil ? 1 : 0) +
    (f.show !== "all" ? 1 : 0) + (f.colors.length ? 1 : 0) + (f.types.length ? 1 : 0)
  );
}

export interface Row {
  card: CardRecord;
  finish: string;
  price: number | null;
  /** Change since last week's price, as a fraction (0.12 = +12%), if it moved 5%+ */
  change: number | null;
  owned: boolean;
}

/** Rarities in these cards (raw value, label, count), common to rare. */
export function rarityCounts(cards: CardRecord[]): [string, number, string][] {
  const m = new Map<string, number>();
  for (const c of cards) if (c.rarity && c.rarity !== "None") m.set(c.rarity, (m.get(c.rarity) ?? 0) + 1);
  const game = cards[0]?.game ?? "";
  return [...m.entries()]
    .map(([r, n]) => [r, n, rarityLabel(game, r)] as [string, number, string])
    .sort((a, b) => rarityRank(a[2]) - rarityRank(b[2]) || b[1] - a[1]);
}

const collectorNumber = (x: string) => {
  const m = x.match(/\d+/);
  return m ? Number(m[0]) : Number.MAX_SAFE_INTEGER;
};

function colorMatch(card: CardRecord, wanted: string[]): boolean {
  if (!wanted.length) return true;
  const cs = card.colors ?? null;
  if (cs == null) return false; // not Magic, or unknown
  return wanted.some((w) => (w === "C" ? cs === "" : w === "M" ? cs.length > 1 : cs.includes(w)));
}

export function applyFilters(
  cards: CardRecord[],
  prices: Map<number, PriceData>,
  owned: Set<number>,
  moves: Map<number, Record<string, number>>,
  f: Filters,
): Row[] {
  const rows: Row[] = [];
  for (const card of cards) {
    if (f.rarities.length && !f.rarities.includes(card.rarity)) continue;
    const isOwned = owned.has(card.pid);
    if (f.show === "owned" && !isOwned) continue;
    if (f.show === "missing" && isOwned) continue;
    if (!colorMatch(card, f.colors)) continue;
    if (f.types.length && !(card.ctype && f.types.includes(card.ctype))) continue;
    const p = prices.get(card.pid);
    const finish = pickFinish(p, f.foil);
    if (f.foil && !/foil/i.test(finish)) continue; // no foil printing
    const price = priceOf(p, finish);
    if (f.min != null && (price == null || price < f.min)) continue;
    if (f.max != null && (price == null || price > f.max)) continue;
    const prev = moves.get(card.pid)?.[finish];
    const change = prev && price != null ? (price - prev) / prev : null;
    rows.push({ card, finish, price, change, owned: isOwned });
  }
  const byNumber = (a: Row, b: Row) =>
    collectorNumber(a.card.number) - collectorNumber(b.card.number) || a.card.number.localeCompare(b.card.number);
  // Missing values always sort last
  const by = (v: (r: Row) => number | null, dir: 1 | -1) => (a: Row, b: Row) => {
    const x = v(a), y = v(b);
    if (x == null || y == null) return x == null ? (y == null ? byNumber(a, b) : 1) : -1;
    return (x - y) * dir || byNumber(a, b);
  };
  switch (f.sort) {
    case "high": return rows.sort(by((r) => r.price, -1));
    case "low": return rows.sort(by((r) => r.price, 1));
    case "name": return rows.sort((a, b) => a.card.name.localeCompare(b.card.name) || byNumber(a, b));
    case "gainers": return rows.filter((r) => (r.change ?? 0) > 0).sort(by((r) => r.change, -1));
    case "losers": return rows.filter((r) => (r.change ?? 0) < 0).sort(by((r) => r.change, 1));
    default: return rows.sort(byNumber);
  }
}

export function percent(change: number): string {
  const v = Math.round(change * 100);
  return `${v > 0 ? "+" : ""}${v}%`;
}

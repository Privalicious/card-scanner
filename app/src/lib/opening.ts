import { money } from "./cards";

/** One card pulled in a pack opening. */
export interface Pull {
  key: string;
  pack: number;
  name: string;
  price: number | null;
}

/** Opening packs or a box: cards are counted per pack, against what it all cost. */
export interface Opening {
  id: string;
  /** What you paid, if entered */
  cost: number | null;
  /** The pack being scanned now, from 1 */
  pack: number;
  /** Pulls already saved to the collection, so they still count after the scan list is emptied */
  saved: Pull[];
}

/** Marks a scanned card as belonging to a pack of an opening. */
export interface PackTag { id: string; pack: number }

export interface PackTotal { pack: number; cards: number; total: number; best: Pull | null }

export interface OpeningSummary {
  cards: number;
  total: number;
  /** Cards with no known price; they count as $0 */
  unpriced: number;
  /** Opened packs with cards in them, in order */
  packs: PackTotal[];
  best: Pull | null;
  average: number;
  /** Total minus cost; null when no cost was entered */
  gain: number | null;
  /** How much of the cost is won back, 0 to 1 */
  progress: number;
}

export function startOpening(cost: number | null = null, id = String(Date.now())): Opening {
  return { id, cost, pack: 1, saved: [] };
}

const better = (a: Pull | null, b: Pull) => ((b.price ?? 0) > (a?.price ?? 0) ? b : a);

/** `listed`: this opening's cards still on the scan list. */
export function summarize(o: Opening, listed: Pull[]): OpeningSummary {
  const packs = new Map<number, PackTotal>();
  let cards = 0, total = 0, unpriced = 0, best: Pull | null = null;
  for (const p of [...o.saved, ...listed]) {
    const price = p.price ?? 0;
    if (p.price == null) unpriced++;
    cards++;
    total += price;
    best = better(best, p);
    const row = packs.get(p.pack) ?? { pack: p.pack, cards: 0, total: 0, best: null };
    packs.set(p.pack, { pack: p.pack, cards: row.cards + 1, total: row.total + price, best: better(row.best, p) });
  }
  const list = [...packs.values()].sort((a, b) => a.pack - b.pack);
  return {
    cards, total, unpriced, packs: list, best,
    average: list.length ? total / list.length : 0,
    gain: o.cost == null ? null : total - o.cost,
    progress: o.cost ? Math.min(1, total / o.cost) : 0,
  };
}

/** "$41.30 of $170.00 · $128.70 to go", or how far ahead you are. */
export function goalLine(o: Opening, s: OpeningSummary): string {
  if (o.cost == null || s.gain == null) return `${money(s.total)} so far`;
  const rest = s.gain >= 0 ? `${money(s.gain)} ahead` : `${money(-s.gain)} to go`;
  return `${money(s.total)} of ${money(o.cost)} · ${rest}`;
}

/** The result as plain text, to post or send. */
export function openingText(o: Opening, s: OpeningSummary): string {
  const n = s.packs.length;
  const lines = [`Opened ${n} pack${n === 1 ? "" : "s"}: ${s.cards} card${s.cards === 1 ? "" : "s"} worth ${money(s.total)}`];
  if (o.cost != null && s.gain != null) lines.push(`Paid ${money(o.cost)}, ${s.gain >= 0 ? "up" : "down"} ${money(Math.abs(s.gain))}`);
  if (s.best) lines.push(`Best pull: ${s.best.name} (${money(s.best.price)})`);
  if (n > 1) lines.push(...s.packs.map((p) => `Pack ${p.pack}: ${money(p.total)}`));
  return lines.join("\n");
}

/** Reads a stored opening; null if there is none or it can't be read. */
export function parseOpening(json: string | null): Opening | null {
  if (!json) return null;
  try {
    const o = JSON.parse(json) as Opening | null;
    return o && typeof o.id === "string" && Number.isInteger(o.pack) && Array.isArray(o.saved) ? o : null;
  } catch {
    return null;
  }
}

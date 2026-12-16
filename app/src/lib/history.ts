import { ungzip } from "pako";
import type { GameKey } from "./match";
import { DATA_BASE } from "./sync";

/** Must match SHARDS in data/src/history.ts */
export const SHARDS = 32;

interface HistShard { days: string[]; p: Record<string, Record<string, (number | null)[]>> }
export interface PriceSeries { days: string[]; prices: (number | null)[] }

// One shard holds ~1/32 of a game's cards; kept for the session, so swiping through a set rarely refetches
const cache = new Map<string, Promise<HistShard | null>>();

function shard(game: GameKey, n: number): Promise<HistShard | null> {
  const key = `${game}-${n}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = fetch(`${DATA_BASE}/hist-${key}.json.gz`)
      .then(async (res) => (res.ok ? (JSON.parse(ungzip(new Uint8Array(await res.arrayBuffer()), { toText: true }) as string) as HistShard) : null))
      .catch(() => null);
    hit.then((h) => { if (!h) cache.delete(key); });
    cache.set(key, hit);
  }
  return hit;
}

/** Weekly market prices for one card and finish, about the last six months; null if none are known. */
export async function priceHistory(card: { pid: number; game: GameKey }, finish: string): Promise<PriceSeries | null> {
  const h = await shard(card.game, card.pid % SHARDS);
  const row = h?.p[String(card.pid)]?.[finish];
  if (!h || !row) return null;
  // Start at the first known price
  const first = row.findIndex((x) => x != null);
  if (first < 0) return null;
  return { days: h.days.slice(first), prices: row.slice(first) };
}

/** Change from the first to the last known price, as a fraction. */
export function seriesChange(s: PriceSeries): number | null {
  const known = s.prices.filter((x): x is number => x != null);
  if (known.length < 2 || !known[0]) return null;
  return known[known.length - 1] / known[0] - 1;
}

// Builds the card catalog and price files the app downloads.
//
// Source of truth for all three games is TCGplayer's catalog and prices,
// mirrored daily by tcgcsv.com (TCGplayer no longer grants new API keys).
// For Magic, each card is also linked to its Scryfall id so the app can show
// Scryfall images and match on Scryfall set codes.
//
// Usage: node src/build.ts [--out DIR] [--games mtg,pokemon,riftbound]
//                          [--max-groups N] [--no-scryfall]

import { mkdir, writeFile } from "node:fs/promises";
import { gzipSync, createGunzip } from "node:zlib";
import { Readable } from "node:stream";
import { createInterface } from "node:readline";
import { join } from "node:path";
import { createHash } from "node:crypto";

const USER_AGENT = "card-scanner-data/0.1";
const TCGCSV = "https://tcgcsv.com/tcgplayer";

export const GAMES = {
  mtg: { categoryId: 1, name: "Magic: The Gathering" },
  pokemon: { categoryId: 3, name: "Pokémon" },
  riftbound: { categoryId: 89, name: "Riftbound" },
} as const;
export type GameKey = keyof typeof GAMES;

interface TcgGroup {
  groupId: number;
  name: string;
  abbreviation: string;
  publishedOn: string;
}
interface TcgProduct {
  productId: number;
  name: string;
  cleanName: string;
  groupId: number;
  extendedData: { name: string; value: string }[];
}
interface TcgPrice {
  productId: number;
  lowPrice: number | null;
  midPrice: number | null;
  marketPrice: number | null;
  subTypeName: string;
}

// ---- output shapes (kept as arrays to keep downloads small) ----

/** [groupId, abbreviation, name, releasedOn (YYYY-MM-DD)] */
export type SetRow = [number, string, string, string];
/** [productId, name, groupId, number, rarity, scryfallId|null] */
export type CardRow = [number, string, number, string, string, string | null];
/** subType -> [low, market] in USD; null where TCGplayer has none */
export type PriceEntry = Record<string, [number | null, number | null]>;

export interface Catalog {
  game: GameKey;
  generatedAt: string;
  sets: SetRow[];
  cards: CardRow[];
}
export interface Prices {
  game: GameKey;
  generatedAt: string;
  /** tcgcsv's own last-updated stamp, i.e. when TCGplayer prices were pulled */
  pricesAsOf: string;
  prices: Record<string, PriceEntry>;
}

// ---- http ----

async function fetchWithRetry(url: string, tries = 4): Promise<Response> {
  let lastErr: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      });
      if (res.ok) return res;
      if (res.status < 500 && res.status !== 429) {
        throw new Error(`${res.status} ${res.statusText} for ${url}`);
      }
      lastErr = new Error(`${res.status} for ${url}`);
    } catch (e) {
      lastErr = e;
    }
    await sleep(1000 * 2 ** i);
  }
  throw lastErr;
}

async function getJson<T>(url: string): Promise<T> {
  return (await (await fetchWithRetry(url)).json()) as T;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Runs fn over items with limited concurrency and a small delay per request. */
async function pool<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
      await sleep(250); // tcgcsv asks scrapers to be gentle
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

// ---- transform ----

const round2 = (n: number | null) => (n == null ? null : Math.round(n * 100) / 100);

function ext(p: TcgProduct, key: string): string | undefined {
  return (p.extendedData ?? []).find((e) => e.name === key)?.value;
}

/** Singles have a collector number; sealed product, sleeves etc. do not. */
export function isSingle(p: TcgProduct): boolean {
  return !!ext(p, "Number");
}

export function toCardRow(p: TcgProduct, scryfall?: Map<number, string>): CardRow {
  return [
    p.productId,
    p.cleanName || p.name,
    p.groupId,
    ext(p, "Number") ?? "",
    ext(p, "Rarity") ?? "",
    scryfall?.get(p.productId) ?? null,
  ];
}

export function toPriceEntries(prices: TcgPrice[], keep: Set<number>): Record<string, PriceEntry> {
  const out: Record<string, PriceEntry> = {};
  for (const pr of prices) {
    if (!keep.has(pr.productId)) continue;
    if (pr.lowPrice == null && pr.marketPrice == null) continue;
    (out[pr.productId] ??= {})[pr.subTypeName] = [round2(pr.lowPrice), round2(pr.marketPrice)];
  }
  return out;
}

// ---- scryfall ----

/** Streams Scryfall's default-cards bulk file into tcgplayerId -> scryfallId. */
async function loadScryfallMap(): Promise<Map<number, string>> {
  const meta = await getJson<{ jsonl_download_uri?: string; download_uri?: string }>(
    "https://api.scryfall.com/bulk-data/default-cards",
  );
  const uri = meta.jsonl_download_uri;
  if (!uri) throw new Error("Scryfall bulk entry has no jsonl_download_uri");
  log(`scryfall: downloading ${uri}`);
  const res = await fetchWithRetry(uri);
  const body = Readable.fromWeb(res.body as any);
  const lines = createInterface({ input: uri.endsWith(".gz") ? body.pipe(createGunzip()) : body });
  const map = new Map<number, string>();
  for await (const line of lines) {
    if (!line.trim()) continue;
    const c = JSON.parse(line);
    if (c.tcgplayer_id) map.set(c.tcgplayer_id, c.id);
    if (c.tcgplayer_etched_id) map.set(c.tcgplayer_etched_id, c.id);
  }
  log(`scryfall: ${map.size} tcgplayer ids mapped`);
  return map;
}

// ---- main ----

function log(msg: string) {
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${msg}`);
}

function sha(buf: Buffer) {
  return createHash("sha256").update(buf).digest("hex").slice(0, 16);
}

async function buildGame(game: GameKey, opts: { maxGroups?: number; scryfall?: Map<number, string> }) {
  const { categoryId } = GAMES[game];
  let groups = (await getJson<{ results: TcgGroup[] }>(`${TCGCSV}/${categoryId}/groups`)).results;
  if (opts.maxGroups) groups = groups.slice(0, opts.maxGroups);
  log(`${game}: ${groups.length} sets`);

  const perGroup = await pool(groups, 4, async (g) => {
    const [products, prices] = await Promise.all([
      getJson<{ results: TcgProduct[] }>(`${TCGCSV}/${categoryId}/${g.groupId}/products`),
      getJson<{ results: TcgPrice[] }>(`${TCGCSV}/${categoryId}/${g.groupId}/prices`),
    ]);
    return { g, products: products.results, prices: prices.results };
  });

  const sets: SetRow[] = [];
  const cards: CardRow[] = [];
  const prices: Record<string, PriceEntry> = {};
  for (const { g, products, prices: pr } of perGroup) {
    const singles = products.filter(isSingle);
    if (!singles.length) continue;
    sets.push([g.groupId, g.abbreviation, g.name, (g.publishedOn ?? "").slice(0, 10)]);
    const ids = new Set<number>();
    for (const p of singles) {
      cards.push(toCardRow(p, opts.scryfall));
      ids.add(p.productId);
    }
    Object.assign(prices, toPriceEntries(pr, ids));
  }
  log(`${game}: ${cards.length} cards, ${Object.keys(prices).length} priced`);
  return { sets, cards, prices };
}

async function main() {
  const args = process.argv.slice(2);
  const arg = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const outDir = arg("--out") ?? "out";
  const games = (arg("--games")?.split(",") ?? Object.keys(GAMES)) as GameKey[];
  const maxGroups = arg("--max-groups") ? Number(arg("--max-groups")) : undefined;
  const useScryfall = !args.includes("--no-scryfall") && games.includes("mtg");

  await mkdir(outDir, { recursive: true });
  const generatedAt = new Date().toISOString();
  const pricesAsOf = (await (await fetchWithRetry("https://tcgcsv.com/last-updated.txt")).text()).trim();
  const scryfall = useScryfall ? await loadScryfallMap() : undefined;

  const manifest: Record<string, unknown> = { generatedAt, pricesAsOf, source: "tcgcsv.com (TCGplayer)", games: {} };
  for (const game of games) {
    const { sets, cards, prices } = await buildGame(game, { maxGroups, scryfall: game === "mtg" ? scryfall : undefined });
    const catalog: Catalog = { game, generatedAt, sets, cards };
    const priceFile: Prices = { game, generatedAt, pricesAsOf, prices };
    const catGz = gzipSync(JSON.stringify(catalog), { level: 9 });
    const priceGz = gzipSync(JSON.stringify(priceFile), { level: 9 });
    await writeFile(join(outDir, `${game}-catalog.json.gz`), catGz);
    await writeFile(join(outDir, `${game}-prices.json.gz`), priceGz);
    (manifest.games as any)[game] = {
      name: GAMES[game].name,
      cards: cards.length,
      catalog: { file: `${game}-catalog.json.gz`, bytes: catGz.length, sha: sha(catGz) },
      prices: { file: `${game}-prices.json.gz`, bytes: priceGz.length, sha: sha(priceGz) },
    };
    log(`${game}: catalog ${(catGz.length / 1024).toFixed(0)} KB, prices ${(priceGz.length / 1024).toFixed(0)} KB`);
  }
  await writeFile(join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2));
  log("done");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

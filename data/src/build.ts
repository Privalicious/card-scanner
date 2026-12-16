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
import { gzipSync, gunzipSync, createGunzip } from "node:zlib";
import { Readable } from "node:stream";
import { createInterface } from "node:readline";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { fingerprintJpeg, needsPrint } from "./prints.ts";
import { buildDictionary, loadTcgdexSets } from "./jpnames.ts";

const USER_AGENT = "card-scanner-data/0.1";
const TCGCSV = "https://tcgcsv.com/tcgplayer";

export const GAMES = {
  mtg: { categoryId: 1, name: "Magic: The Gathering" },
  pokemon: { categoryId: 3, name: "Pokémon" },
  riftbound: { categoryId: 89, name: "Riftbound" },
  // Japanese printings; TCGplayer lists them with English names and the card's own set number
  pokemonjp: { categoryId: 85, name: "Pokémon (Japan)" },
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
/**
 * [productId, name, groupId, number, rarity, image]
 * image: a Scryfall id for Magic, a full picture URL for Riftbound (Riot's
 * own art, used where TCGplayer has no picture), or null.
 */
export type CardRow = [number, string, number, string, string, string | null, string?, string?];
// Magic only, from Scryfall: [6] colours as WUBRG letters ("" = colourless), [7] main card type

/** Market prices from about a week ago, for "price movers": pid -> finish -> market then. */
export interface Moves { since: string; prev: Record<string, Record<string, number>> }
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
  /** Cards worth $1+ whose market price moved 5%+ since `moves.since` */
  moves?: Moves;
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
  return p.extendedData.find((e) => e.name === key)?.value;
}

/**
 * Singles have a collector number or a rarity; sealed product, sleeves etc.
 * have neither. Magic cards from before collector numbers were printed
 * (Alpha to about 1998) only have a rarity.
 */
export function isSingle(p: TcgProduct): boolean {
  return !!ext(p, "Number") || !!ext(p, "Rarity");
}

export function toCardRow(p: TcgProduct, scryfall?: Map<number, string>): CardRow {
  const row: CardRow = [
    p.productId,
    p.cleanName || p.name,
    p.groupId,
    ext(p, "Number") ?? mtgNumberById.get(p.productId) ?? "",
    ext(p, "Rarity") ?? "",
    scryfall?.get(p.productId) ?? null,
  ];
  const info = scryfall && mtgInfoById.get(p.productId);
  if (info) row.push(info.colors, info.type);
  return row;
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

// ---- card details (rules text, stats, legality) ----

/** One card's details: labelled fields, and for Magic a legality letter per format in DETAIL_FORMATS. */
export interface Detail { f: [string, string][]; l?: string }
export interface Details { game: GameKey; generatedAt: string; formats?: string[]; entries: Detail[]; cards: [number, number][] }

/** Magic formats shown on the card page, in this order. */
export const DETAIL_FORMATS = ["standard", "pioneer", "modern", "legacy", "vintage", "commander", "pauper"];
const LEGAL_CODES: Record<string, string> = { legal: "l", not_legal: "n", banned: "b", restricted: "r" };

// TCGplayer fields that are already shown elsewhere or are not about play
const SKIP_FIELDS = new Set(["Rarity", "Number", "Flavor Text", "FlavorText", "UPC", "Card Number", "Release Date"]);
const FIELD_LABELS: Record<string, string> = { RetreatCost: "Retreat Cost", CardType: "Card Type", CardText: "Card Text" };

/** Strips TCGplayer's HTML (line breaks, bold) from a field value. */
export function cleanText(v: string): string {
  return v
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&eacute;/g, "é").replace(/&nbsp;/g, " ")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .trim();
}

/** Details of a Pokémon or Riftbound card from TCGplayer's extended data. */
export function detailFromProduct(p: TcgProduct): Detail | null {
  const f: [string, string][] = [];
  for (const e of p.extendedData) {
    if (SKIP_FIELDS.has(e.name) || !e.value) continue;
    const v = cleanText(e.value);
    if (v) f.push([FIELD_LABELS[e.name] ?? e.name, v]);
  }
  return f.length ? { f } : null;
}

interface ScryFace { name?: string; mana_cost?: string; type_line?: string; oracle_text?: string; power?: string; toughness?: string; loyalty?: string; defense?: string }

/** Details of a Magic card from Scryfall: cost, type, rules text, stats per face, and legality. */
export function mtgDetail(c: ScryFace & { card_faces?: ScryFace[]; legalities?: Record<string, string> }): Detail {
  const faces = c.card_faces?.length ? c.card_faces : [c];
  const f: [string, string][] = [];
  for (const face of faces) {
    if (faces.length > 1 && face.name) f.push(["Face", face.name]);
    if (face.mana_cost) f.push(["Mana cost", face.mana_cost]);
    if (face.type_line) f.push(["Type", face.type_line]);
    if (face.oracle_text) f.push(["Text", face.oracle_text]);
    if (face.power != null && face.toughness != null) f.push(["Power/Toughness", `${face.power}/${face.toughness}`]);
    if (face.loyalty) f.push(["Loyalty", face.loyalty]);
    if (face.defense) f.push(["Defense", face.defense]);
  }
  const l = DETAIL_FORMATS.map((fmt) => LEGAL_CODES[c.legalities?.[fmt] ?? ""] ?? "n").join("");
  return { f, l };
}

/** Packs details, sharing one entry between cards with identical details (reprints). */
export function packDetails(game: GameKey, generatedAt: string, byPid: Map<number, Detail>): Details {
  const entries: Detail[] = [];
  const index = new Map<string, number>();
  const cards: [number, number][] = [];
  for (const [pid, d] of byPid) {
    const key = JSON.stringify(d);
    let i = index.get(key);
    if (i == null) {
      i = entries.length;
      entries.push(d);
      index.set(key, i);
    }
    cards.push([pid, i]);
  }
  return { game, generatedAt, ...(game === "mtg" ? { formats: DETAIL_FORMATS } : {}), entries, cards };
}

// ---- scryfall ----

export interface MtgInfo { colors: string; type: string }
const MAIN_TYPES = ["Creature", "Planeswalker", "Battle", "Land", "Instant", "Sorcery", "Artifact", "Enchantment"];

/** Colour letters and main card type from a Scryfall card (front face for two-faced cards). */
export function mtgInfo(c: { colors?: string[]; type_line?: string; layout?: string; card_faces?: { colors?: string[]; type_line?: string }[] }): MtgInfo {
  const face = c.card_faces?.[0];
  const colors = (c.colors ?? face?.colors ?? []).join("");
  const typeLine = (face?.type_line ?? c.type_line ?? "").split("—")[0];
  const isToken = c.layout === "token" || c.layout === "double_faced_token" || /\bToken\b/.test(typeLine);
  const type = isToken ? "Token" : MAIN_TYPES.find((t) => typeLine.includes(t)) ?? "Other";
  return { colors, type };
}

export const mtgInfoById = new Map<number, MtgInfo>();
/** Rules text and legality, shared by reprints: tcgplayer id -> oracle id -> detail */
export const mtgOracleById = new Map<number, string>();
export const mtgDetailByOracle = new Map<string, Detail>();
/** Scryfall's collector number, for old cards TCGplayer lists without one. */
export const mtgNumberById = new Map<number, string>();

/** Streams Scryfall's default-cards bulk file into tcgplayerId -> scryfallId (and fills mtgInfoById). */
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
    const info = mtgInfo(c);
    const oracle: string | undefined = c.oracle_id ?? c.card_faces?.[0]?.oracle_id;
    if (oracle && !mtgDetailByOracle.has(oracle)) mtgDetailByOracle.set(oracle, mtgDetail(c));
    for (const tid of [c.tcgplayer_id, c.tcgplayer_etched_id]) {
      if (!tid) continue;
      map.set(tid, c.id);
      mtgInfoById.set(tid, info);
      if (c.collector_number) mtgNumberById.set(tid, String(c.collector_number));
      if (oracle) mtgOracleById.set(tid, oracle);
    }
  }
  log(`scryfall: ${map.size} tcgplayer ids mapped`);
  return map;
}

// ---- riftbound pictures ----

export interface RiftImages { byId: Map<number, string>; byName: Map<string, string> }

/** Riot's card pictures from Riftcodex (an unofficial Riftbound card API), by TCGplayer id and by name. */
async function loadRiftboundImages(): Promise<RiftImages> {
  const map = new Map<number, string>();
  const byName = new Map<string, string>();
  try {
    let pages = 1;
    for (let page = 1; page <= pages; page++) {
      const j = await getJson<{ pages: number; items: {
        tcgplayer_id?: string | null;
        media?: { image_url?: string };
        metadata?: { clean_name?: string; alternate_art?: boolean; signature?: boolean };
      }[] }>(
        `https://api.riftcodex.com/cards?size=100&page=${page}`,
      );
      pages = j.pages;
      for (const c of j.items) {
        const url = c.media?.image_url;
        if (!url) continue;
        if (c.tcgplayer_id) map.set(Number(c.tcgplayer_id), url);
        const key = c.metadata?.clean_name?.toLowerCase();
        // By name, the plain printing wins over alternate art
        if (key && (!byName.has(key) || !(c.metadata?.alternate_art || c.metadata?.signature))) byName.set(key, url);
      }
    }
  } catch (e) {
    log(`riftcodex: skipped (${(e as Error).message})`); // pictures are a nice-to-have
  }
  log(`riftcodex: ${map.size} pictures by id, ${byName.size} by name`);
  return { byId: map, byName };
}

/**
 * A picture for a TCGplayer product: its own, else the card with the longest
 * matching name (promos such as "Jinx Loose Cannon Metal Prize Wall" get Jinx's art).
 */
export function riftImageFor(pid: number, name: string, images: RiftImages): string | null {
  const own = images.byId.get(pid);
  if (own) return own;
  const words = name.toLowerCase().split(/\s+/);
  for (let n = words.length; n >= 2; n--) {
    const hit = images.byName.get(words.slice(0, n).join(" "));
    if (hit) return hit;
  }
  return null;
}

// ---- price movers ----

const RELEASES = "https://github.com/Privalicious/card-scanner/releases/download";

/** The dated price file from 7 days ago, or the oldest kept since then. */
async function loadOldPrices(game: GameKey, today: Date): Promise<{ day: string; prices: Record<string, PriceEntry> } | null> {
  for (let back = 7; back >= 1; back--) {
    const d = new Date(today.getTime() - back * 86400e3).toISOString().slice(0, 10);
    try {
      const res = await fetch(`${RELEASES}/prices-${d.slice(0, 7)}/${d}-${game}-prices.json.gz`, { headers: { "User-Agent": USER_AGENT } });
      if (!res.ok) continue;
      const file = JSON.parse(gunzipSync(Buffer.from(await res.arrayBuffer())).toString()) as Prices;
      return { day: d, prices: file.prices };
    } catch {
      // try a more recent day
    }
  }
  return null;
}

export function computeMoves(now: Record<string, PriceEntry>, old: Record<string, PriceEntry>): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const [pid, finishes] of Object.entries(now)) {
    for (const [finish, [, market]] of Object.entries(finishes)) {
      const before = old[pid]?.[finish]?.[1];
      if (market == null || before == null || Math.max(market, before) < 1) continue;
      if (Math.abs(market - before) / before < 0.05) continue;
      (out[pid] ??= {})[finish] = before;
    }
  }
  return out;
}

// ---- print fingerprints ----

/** Fingerprints of TCGplayer's product images, for telling apart printings with identical text. */
async function buildPrints(pids: number[]): Promise<Record<string, number[]>> {
  const out: Record<string, number[]> = {};
  await pool(pids, 4, async (pid) => {
    try {
      const res = await fetchWithRetry(`https://tcgplayer-cdn.tcgplayer.com/product/${pid}_in_1000x1000.jpg`);
      out[pid] = fingerprintJpeg(new Uint8Array(await res.arrayBuffer()));
    } catch (e) {
      log(`print ${pid}: ${(e as Error).message}`);
    }
  });
  return out;
}

// ---- main ----

function log(msg: string) {
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${msg}`);
}

function sha(buf: Buffer) {
  return createHash("sha256").update(buf).digest("hex").slice(0, 16);
}

/**
 * Release day per set. Some older sets and promo groups carry no real date:
 * TCGplayer fills in the time the file was made (e.g. 2026-12-14T20:00:06Z)
 * instead of a midnight date. Those get the date of the set listed just
 * before them on TCGplayer (group ids rise roughly in release order), so they
 * sort among their own era instead of at the top as "new".
 */
export function releaseDatesOf(groups: { groupId: number; publishedOn?: string }[]): Map<number, string> {
  const real = (p?: string) => !!p && /T00:00:00(\.0+)?$/.test(p);
  const dated = groups.filter((g) => real(g.publishedOn)).sort((a, b) => a.groupId - b.groupId);
  const out = new Map<number, string>();
  for (const g of groups) {
    if (real(g.publishedOn)) {
      out.set(g.groupId, g.publishedOn!.slice(0, 10));
      continue;
    }
    const before = dated.filter((d) => d.groupId < g.groupId).at(-1) ?? dated[0];
    out.set(g.groupId, before ? before.publishedOn!.slice(0, 10) : (g.publishedOn ?? "").slice(0, 10));
  }
  return out;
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

  const releaseDates = releaseDatesOf(groups);
  const sets: SetRow[] = [];
  const cards: CardRow[] = [];
  const prices: Record<string, PriceEntry> = {};
  const details = new Map<number, Detail>();
  for (const { g, products, prices: pr } of perGroup) {
    const singles = products.filter(isSingle);
    if (!singles.length) continue;
    sets.push([g.groupId, g.abbreviation, g.name, releaseDates.get(g.groupId) ?? ""]);
    const ids = new Set<number>();
    for (const p of singles) {
      cards.push(toCardRow(p, opts.scryfall));
      ids.add(p.productId);
      const oracle = mtgOracleById.get(p.productId);
      const d = game === "mtg" ? (oracle ? mtgDetailByOracle.get(oracle) : undefined) : detailFromProduct(p);
      if (d) details.set(p.productId, d);
    }
    Object.assign(prices, toPriceEntries(pr, ids));
  }
  log(`${game}: ${cards.length} cards, ${Object.keys(prices).length} priced`);
  return { sets, cards, prices, details };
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
    const { sets, cards, prices, details } = await buildGame(game, { maxGroups, scryfall: game === "mtg" ? scryfall : undefined });
    if (game === "riftbound") {
      const images = await loadRiftboundImages();
      for (const c of cards) c[5] = riftImageFor(c[0], c[1], images);
    }
    const catalog: Catalog = { game, generatedAt, sets, cards };
    const priceFile: Prices = { game, generatedAt, pricesAsOf, prices };
    const old = await loadOldPrices(game, new Date());
    if (old) {
      priceFile.moves = { since: old.day, prev: computeMoves(prices, old.prices) };
      log(`${game}: ${Object.keys(priceFile.moves.prev).length} price movers since ${old.day}`);
    }
    const catGz = gzipSync(JSON.stringify(catalog), { level: 9 });
    const priceGz = gzipSync(JSON.stringify(priceFile), { level: 9 });
    await writeFile(join(outDir, `${game}-catalog.json.gz`), catGz);
    await writeFile(join(outDir, `${game}-prices.json.gz`), priceGz);
    const entry: Record<string, unknown> = {
      name: GAMES[game].name,
      cards: cards.length,
      catalog: { file: `${game}-catalog.json.gz`, bytes: catGz.length, sha: sha(catGz) },
      prices: { file: `${game}-prices.json.gz`, bytes: priceGz.length, sha: sha(priceGz) },
    };
    if (details.size) {
      const buf = gzipSync(JSON.stringify(packDetails(game, generatedAt, details)), { level: 9 });
      await writeFile(join(outDir, `${game}-details.json.gz`), buf);
      entry.details = { file: `${game}-details.json.gz`, bytes: buf.length, sha: sha(buf) };
      log(`${game}: details for ${details.size} cards, ${(buf.length / 1024).toFixed(0)} KB`);
    }
    const printCards = cards.filter((c) => needsPrint(game, c[1]));
    if (printCards.length) {
      const prints = await buildPrints(printCards.map((c) => c[0]));
      const buf = Buffer.from(JSON.stringify({ game, generatedAt, grid: [6, 8], prints }));
      await writeFile(join(outDir, `${game}-prints.json`), buf);
      entry.prints = { file: `${game}-prints.json`, bytes: buf.length, sha: sha(buf), count: Object.keys(prints).length };
      log(`${game}: ${Object.keys(prints).length} print fingerprints`);
    }
    if (game === "pokemonjp") {
      try {
        const names = buildDictionary(sets, cards, await loadTcgdexSets());
        const buf = gzipSync(JSON.stringify({ game, generatedAt, source: "tcgdex.dev", names }), { level: 9 });
        await writeFile(join(outDir, `${game}-names.json.gz`), buf);
        entry.names = { file: `${game}-names.json.gz`, bytes: buf.length, sha: sha(buf), count: Object.keys(names).length };
        log(`${game}: ${Object.keys(names).length} Japanese names`);
      } catch (e) {
        log(`${game}: no Japanese names (${(e as Error).message})`);
      }
    }
    (manifest.games as any)[game] = entry;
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

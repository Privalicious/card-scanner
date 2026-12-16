// Keeps about a year of weekly market prices for every card, for the price chart on the app's card page.
//
// The history lives in the data-latest release as small shards, hist-<game>-<nn>.json.gz, one per
// (productId % SHARDS), so the app downloads only the one shard a card is in.
// Each daily run downloads the shards, adds today's price (a new point once a week, otherwise today's
// replaces the newest point) and writes them to --out for upload.
// With no shards yet, it backfills weekly points from tcgcsv.com's daily price archives
// (https://tcgcsv.com/archive/tcgplayer/prices-YYYY-MM-DD.ppmd.7z, kept since 2024-02-08), which needs 7z.
//
// Usage: node src/history.ts --out out [--weeks 26] [--games mtg,pokemon]

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { GAMES, type GameKey, type Prices } from "./build.ts";

export const SHARDS = 32;
const MAX_POINTS = 53;
const WEEK = 7 * 86400e3;
const USER_AGENT = "card-scanner-data/0.1";
const RELEASE = "https://github.com/Privalicious/card-scanner/releases/download/data-latest";

/** days[i] is the date of point i; p[pid][finish][i] is the market price that day, or null. */
export interface HistShard { game: GameKey; shard: number; days: string[]; p: Record<string, Record<string, (number | null)[]>> }

export const shardOf = (pid: number | string) => Number(pid) % SHARDS;
const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`);

/**
 * Adds one day's market prices to a shard. Points are a week apart, plus a newest point that follows
 * today: while it is less than a week after the point before it, each new day replaces it.
 */
export function addDay(h: HistShard, day: string, market: Map<string, Record<string, number | null>>) {
  const { days } = h;
  if (days.length && days[days.length - 1] >= day && days[days.length - 1] !== day) return; // older than what we have
  const n = days.length;
  const replace = n > 0 && (days[n - 1] === day || (n >= 2 && dayMs(days[n - 1]) - dayMs(days[n - 2]) < WEEK));
  const at = replace ? days.length - 1 : days.length;
  days[at] = day;
  // A replaced point starts empty: a card with no price today shouldn't keep yesterday's
  if (replace) for (const finishes of Object.values(h.p)) for (const row of Object.values(finishes)) if (row.length > at) row[at] = null;
  for (const [pid, finishes] of market) {
    for (const [finish, price] of Object.entries(finishes)) {
      const row = ((h.p[pid] ??= {})[finish] ??= []);
      while (row.length < at) row.push(null);
      row[at] = price;
    }
  }
  // Keep every row the same length as days, and drop the oldest points past the limit
  const drop = Math.max(0, days.length - MAX_POINTS);
  days.splice(0, drop);
  for (const [pid, finishes] of Object.entries(h.p)) {
    for (const [finish, row] of Object.entries(finishes)) {
      while (row.length < days.length + drop) row.push(null);
      row.splice(0, drop);
      if (row.every((x) => x == null)) delete finishes[finish];
    }
    if (!Object.keys(finishes).length) delete h.p[pid];
  }
}

/** Market prices from a prices file, split by shard: shard -> pid -> finish -> market */
export function splitMarket(prices: Prices["prices"]): Map<number, Map<string, Record<string, number | null>>> {
  const out = new Map<number, Map<string, Record<string, number | null>>>();
  for (const [pid, entry] of Object.entries(prices)) {
    const m: Record<string, number | null> = {};
    for (const [finish, [, market]] of Object.entries(entry)) if (market != null) m[finish] = market;
    if (!Object.keys(m).length) continue;
    const s = shardOf(pid);
    if (!out.has(s)) out.set(s, new Map());
    out.get(s)!.set(pid, m);
  }
  return out;
}

async function download(url: string): Promise<Buffer | null> {
  for (let i = 0; i < 4; i++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
      if (res.status === 404) return null;
      if (res.ok) return Buffer.from(await res.arrayBuffer());
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
  }
  return null;
}

/** One day's market prices for the given games from tcgcsv's archive: game -> pid -> finish -> market */
async function archiveDay(day: string, games: GameKey[]): Promise<Map<GameKey, Prices["prices"]> | null> {
  const buf = await download(`https://tcgcsv.com/archive/tcgplayer/prices-${day}.ppmd.7z`);
  if (!buf) return null;
  const dir = await mkdtemp(join(tmpdir(), "hist-"));
  try {
    await writeFile(join(dir, "a.7z"), buf);
    const wanted = games.map((g) => `${day}/${GAMES[g].categoryId}/*`);
    execFileSync("7z", ["x", "-y", `-o${dir}`, join(dir, "a.7z"), ...wanted, "-r"], { stdio: "ignore" });
    const out = new Map<GameKey, Prices["prices"]>();
    for (const g of games) {
      const prices: Prices["prices"] = {};
      const catDir = join(dir, day, String(GAMES[g].categoryId));
      if (!existsSync(catDir)) continue;
      for (const group of await readdir(catDir)) {
        const file = join(catDir, group, "prices");
        if (!existsSync(file)) continue;
        const { results } = JSON.parse(await readFile(file, "utf8")) as { results: { productId: number; marketPrice: number | null; subTypeName: string }[] };
        for (const r of results) {
          if (r.marketPrice == null) continue;
          (prices[r.productId] ??= {})[r.subTypeName] = [null, Math.round(r.marketPrice * 100) / 100];
        }
      }
      out.set(g, prices);
    }
    return out;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function main() {
  const args = process.argv.slice(2);
  const arg = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const outDir = arg("--out") ?? "out";
  const weeks = Number(arg("--weeks") ?? 26);
  const manifest = JSON.parse(await readFile(join(outDir, "manifest.json"), "utf8"));
  const games = (arg("--games")?.split(",") ?? Object.keys(manifest.games)) as GameKey[];
  const today = String(manifest.pricesAsOf ?? manifest.generatedAt).slice(0, 10);

  const shards = new Map<GameKey, HistShard[]>();
  const backfill: GameKey[] = [];
  for (const game of games) {
    const list: HistShard[] = [];
    for (let s = 0; s < SHARDS; s++) {
      const buf = await download(`${RELEASE}/hist-${game}-${s}.json.gz`);
      if (!buf) break;
      list.push(JSON.parse(gunzipSync(buf).toString()) as HistShard);
    }
    if (list.length === SHARDS) shards.set(game, list);
    else {
      shards.set(game, Array.from({ length: SHARDS }, (_, shard) => ({ game, shard, days: [], p: {} })));
      backfill.push(game);
    }
  }

  // Today's prices; their cards (singles only) are the ones the history keeps
  const todays = new Map<GameKey, Prices["prices"]>();
  for (const game of games) {
    todays.set(game, (JSON.parse(gunzipSync(await readFile(join(outDir, `${game}-prices.json.gz`))).toString()) as Prices).prices);
  }

  if (backfill.length) {
    console.log(`[history] backfilling ${weeks} weeks for ${backfill.join(", ")}`);
    for (let k = weeks; k >= 1; k--) {
      const day = new Date(dayMs(today) - k * WEEK).toISOString().slice(0, 10);
      const got = await archiveDay(day, backfill);
      if (!got) { console.log(`[history] no archive for ${day}`); continue; }
      for (const [game, all] of got) {
        const keep = todays.get(game)!;
        const prices = Object.fromEntries(Object.entries(all).filter(([pid]) => pid in keep));
        for (const [s, market] of splitMarket(prices)) addDay(shards.get(game)![s], day, market);
        // Pad shards with no cards that day, so every shard shares the same days
        for (const h of shards.get(game)!) if (h.days[h.days.length - 1] !== day) addDay(h, day, new Map());
      }
      console.log(`[history] ${day} done`);
    }
  }

  for (const game of games) {
    const split = splitMarket(todays.get(game)!);
    let bytes = 0;
    for (const h of shards.get(game)!) {
      addDay(h, today, split.get(h.shard) ?? new Map());
      const buf = gzipSync(JSON.stringify(h), { level: 9 });
      bytes += buf.length;
      await writeFile(join(outDir, `hist-${game}-${h.shard}.json.gz`), buf);
    }
    const days = shards.get(game)![0].days;
    manifest.games[game].history = { prefix: `hist-${game}-`, shards: SHARDS, from: days[0], points: days.length };
    console.log(`[history] ${game}: ${days.length} points from ${days[0]}, ${(bytes / 1024).toFixed(0)} KB in ${SHARDS} shards`);
  }
  await writeFile(join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

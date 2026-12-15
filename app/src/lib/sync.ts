import { ungzip } from "pako";
import { setJpNames } from "./jpNames";
import { getDb, getMeta, replaceDetails, replacePrints, setMeta, type DetailsFile } from "./db";
import type { GameKey } from "./match";
import { catalogNorm, numberKey } from "./text";

/** Files built daily by the data/ pipeline in this repo. */
export const DATA_BASE = "https://github.com/Privalicious/card-scanner/releases/download/data-latest";

export const GAME_LABELS: Record<GameKey, string> = {
  mtg: "Magic",
  pokemon: "Pokémon",
  riftbound: "Riftbound",
  pokemonjp: "Pokémon JP",
};
export const ALL_GAMES: GameKey[] = ["mtg", "pokemon", "riftbound", "pokemonjp"];

interface FileInfo { file: string; bytes: number; sha: string }
interface Manifest {
  generatedAt: string;
  pricesAsOf: string;
  games: Record<GameKey, { name: string; cards: number; catalog: FileInfo; prices: FileInfo; prints?: FileInfo & { count: number }; details?: FileInfo; names?: FileInfo & { count: number } }>;
}

export type Progress = (msg: string) => void;

async function fetchGz<T>(file: string): Promise<T> {
  const res = await fetch(`${DATA_BASE}/${file}`);
  if (!res.ok) throw new Error(`Download failed (${res.status}) for ${file}`);
  const buf = new Uint8Array(await res.arrayBuffer());
  return JSON.parse(ungzip(buf, { toText: true }) as string) as T;
}

export async function enabledGames(): Promise<GameKey[]> {
  const v = await getMeta("games");
  // Always in the same order (Magic first), whatever order they were switched on in
  const on = v ? (JSON.parse(v) as GameKey[]) : [];
  return ALL_GAMES.filter((g) => on.includes(g));
}

export async function setEnabledGames(games: GameKey[]) {
  await setMeta("games", JSON.stringify(games));
}

export async function lastSync(): Promise<{ pricesAsOf: string | null; checkedAt: string | null }> {
  return { pricesAsOf: await getMeta("pricesAsOf"), checkedAt: await getMeta("checkedAt") };
}

/**
 * Brings the phone's card database up to date. Only files whose hash changed
 * are downloaded, so a normal daily sync is just the price files.
 */
export async function sync(onProgress: Progress = () => {}, force = false): Promise<void> {
  const games = await enabledGames();
  if (!games.length) return;
  onProgress("Checking for new data…");
  const res = await fetch(`${DATA_BASE}/manifest.json`);
  if (!res.ok) throw new Error(`Could not reach card data (${res.status})`);
  const manifest = (await res.json()) as Manifest;

  for (const game of games) {
    const info = manifest.games[game];
    if (!info) continue;
    const label = GAME_LABELS[game];
    if (force || (await getMeta(`catalog:${game}`)) !== info.catalog.sha) {
      onProgress(`Downloading ${label} cards (${(info.catalog.bytes / 1e6).toFixed(1)} MB)…`);
      await importCatalog(game, await fetchGz(info.catalog.file), (n) =>
        onProgress(`Saving ${label} cards… ${n.toLocaleString()}`),
      );
      await setMeta(`catalog:${game}`, info.catalog.sha);
    }
    if (force || (await getMeta(`prices:${game}`)) !== info.prices.sha) {
      onProgress(`Downloading ${label} prices…`);
      await importPrices(game, await fetchGz(info.prices.file), manifest.pricesAsOf);
      await setMeta(`prices:${game}`, info.prices.sha);
    }
    if (info.prints && (force || (await getMeta(`prints:${game}`)) !== info.prints.sha)) {
      onProgress(`Downloading ${label} card art fingerprints…`);
      const res = await fetch(`${DATA_BASE}/${info.prints.file}`);
      if (res.ok) {
        const file = (await res.json()) as { prints: Record<string, number[]> };
        await replacePrints(file.prints);
        await setMeta(`prints:${game}`, info.prints.sha);
      }
    }
    if (info.details && (force || (await getMeta(`details:${game}`)) !== info.details.sha)) {
      onProgress(`Downloading ${label} rules text…`);
      await replaceDetails(game, await fetchGz<DetailsFile>(info.details.file));
      await setMeta(`details:${game}`, info.details.sha);
    }
    if (info.names && (force || (await getMeta(`names:${game}`)) !== info.names.sha)) {
      onProgress(`Downloading ${label} Japanese names…`);
      const file = await fetchGz<{ names: Record<string, string> }>(info.names.file);
      await setMeta("jpNames", JSON.stringify(file.names));
      setJpNames(file.names);
      await setMeta(`names:${game}`, info.names.sha);
    }
  }
  await setMeta("pricesAsOf", manifest.pricesAsOf);
  await setMeta("checkedAt", new Date().toISOString());
  onProgress("Up to date");
}

type CardRow = [number, string, number, string, string, string | null, string?, string?];
interface CatalogFile { game: GameKey; sets: [number, string, string, string][]; cards: CardRow[] }

async function importCatalog(game: GameKey, cat: CatalogFile, progress: (n: number) => void) {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync("DELETE FROM sets WHERE game = ?", game);
    await db.runAsync("DELETE FROM cards WHERE game = ?", game);
    for (const chunk of chunks(cat.sets, 100)) {
      await db.runAsync(
        `INSERT OR REPLACE INTO sets (game, id, abbr, name, released) VALUES ${chunk.map(() => "(?,?,?,?,?)").join(",")}`,
        chunk.flatMap((s) => [game, ...s]),
      );
    }
    let done = 0;
    for (const chunk of chunks(cat.cards, 250)) {
      await db.runAsync(
        `INSERT OR REPLACE INTO cards (pid, game, name, norm, set_id, number, num_key, rarity, scry, colors, ctype)
         VALUES ${chunk.map(() => "(?,?,?,?,?,?,?,?,?,?,?)").join(",")}`,
        chunk.flatMap(([pid, name, setId, number, rarity, scry, colors, ctype]) => [
          pid, game, name, catalogNorm(name, number), setId, number, numberKey(number), rarity, scry, colors ?? null, ctype ?? null,
        ]),
      );
      done += chunk.length;
      if (done % 5000 < 250) progress(done);
    }
  });
}

interface PricesFile {
  prices: Record<string, Record<string, [number | null, number | null]>>;
  moves?: { since: string; prev: Record<string, Record<string, number>> };
}

async function importPrices(game: GameKey, file: PricesFile, asOf: string) {
  const db = await getDb();
  const day = asOf.slice(0, 10);
  const entries = Object.entries(file.prices);
  await db.withTransactionAsync(async () => {
    for (const chunk of chunks(entries, 400)) {
      await db.runAsync(
        `INSERT OR REPLACE INTO prices (pid, data) VALUES ${chunk.map(() => "(?,?)").join(",")}`,
        chunk.flatMap(([pid, data]) => [Number(pid), JSON.stringify(data)]),
      );
    }
    // Price movers: replace this game's
    await db.runAsync("DELETE FROM moves WHERE pid IN (SELECT pid FROM cards WHERE game = ?)", game);
    const moves = Object.entries(file.moves?.prev ?? {}).flatMap(([pid, f]) => Object.entries(f).map(([finish, prev]) => [Number(pid), finish, prev] as const));
    for (const chunk of chunks(moves, 300)) {
      await db.runAsync(
        `INSERT OR REPLACE INTO moves (pid, finish, prev) VALUES ${chunk.map(() => "(?,?,?)").join(",")}`,
        chunk.flatMap((m) => [...m]),
      );
    }
    if (file.moves) await setMeta(`movesSince:${game}`, file.moves.since);
    // Keep a daily price point for every card you own, for price history
    const owned = await db.getAllAsync<{ pid: number }>("SELECT DISTINCT pid FROM collection");
    for (const { pid } of owned) {
      const p = file.prices[String(pid)];
      if (!p) continue;
      for (const [finish, [low, market]] of Object.entries(p)) {
        await db.runAsync(
          "INSERT OR REPLACE INTO price_history (pid, finish, day, market, low) VALUES (?,?,?,?,?)",
          pid, finish, day, market, low,
        );
      }
    }
  });
}

function* chunks<T>(xs: T[], n: number): Generator<T[]> {
  for (let i = 0; i < xs.length; i += n) yield xs.slice(i, i + n);
}

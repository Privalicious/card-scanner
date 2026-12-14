import * as SQLite from "expo-sqlite";
import type { CandidateCard, GameKey } from "./match";

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) dbPromise = open();
  return dbPromise;
}

const MIGRATIONS = [
  `
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE sets (
    game TEXT NOT NULL, id INTEGER PRIMARY KEY, abbr TEXT, name TEXT, released TEXT
  );
  CREATE TABLE cards (
    pid INTEGER PRIMARY KEY, game TEXT NOT NULL, name TEXT NOT NULL, norm TEXT NOT NULL,
    set_id INTEGER, number TEXT, num_key TEXT, rarity TEXT, scry TEXT
  );
  CREATE INDEX cards_num ON cards (game, num_key);
  CREATE INDEX cards_norm ON cards (game, norm);
  CREATE TABLE prices (pid INTEGER PRIMARY KEY, data TEXT NOT NULL);
  CREATE TABLE collection (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pid INTEGER NOT NULL, game TEXT NOT NULL,
    finish TEXT NOT NULL, condition TEXT NOT NULL DEFAULT 'NM',
    qty INTEGER NOT NULL DEFAULT 1,
    for_trade INTEGER NOT NULL DEFAULT 0, for_sale INTEGER NOT NULL DEFAULT 0,
    binder TEXT, added_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX collection_pid ON collection (pid);
  CREATE TABLE price_history (
    pid INTEGER NOT NULL, finish TEXT NOT NULL, day TEXT NOT NULL, market REAL, low REAL,
    PRIMARY KEY (pid, finish, day)
  );
  `,
];

async function open() {
  const db = await SQLite.openDatabaseAsync("cards.db");
  await db.execAsync("PRAGMA journal_mode = WAL;");
  const row = await db.getFirstAsync<{ user_version: number }>("PRAGMA user_version");
  let v = row?.user_version ?? 0;
  for (; v < MIGRATIONS.length; v++) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(MIGRATIONS[v]);
    });
    await db.execAsync(`PRAGMA user_version = ${v + 1}`);
  }
  return db;
}

export async function getMeta(key: string): Promise<string | null> {
  const db = await getDb();
  return (await db.getFirstAsync<{ value: string }>("SELECT value FROM meta WHERE key = ?", key))?.value ?? null;
}

export async function setMeta(key: string, value: string) {
  const db = await getDb();
  await db.runAsync("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", key, value);
}

export interface CardRecord extends CandidateCard {
  setName: string;
  rarity: string;
  scry: string | null;
}

const CARD_SELECT = `
  SELECT c.pid, c.game, c.name, c.norm, c.number, c.num_key AS numKey, c.rarity, c.scry,
         s.abbr AS setAbbr, s.name AS setName
  FROM cards c LEFT JOIN sets s ON s.id = c.set_id`;

/** Cards sharing a collector number or a 3-letter name prefix with what was read. */
export async function findCandidates(games: GameKey[], numKeys: string[], prefixes: string[]): Promise<CardRecord[]> {
  if (!games.length || (!numKeys.length && !prefixes.length)) return [];
  const db = await getDb();
  const g = games.map(() => "?").join(",");
  const clauses: string[] = [];
  const params: (string | number)[] = [...games];
  if (numKeys.length) {
    clauses.push(`c.num_key IN (${numKeys.map(() => "?").join(",")})`);
    params.push(...numKeys);
  }
  for (const p of prefixes) {
    // Range scan on the norm index; equivalent to LIKE 'abc%'
    clauses.push("(c.norm >= ? AND c.norm < ?)");
    params.push(p, p.slice(0, -1) + String.fromCharCode(p.charCodeAt(p.length - 1) + 1));
  }
  return db.getAllAsync<CardRecord>(
    `${CARD_SELECT} WHERE c.game IN (${g}) AND (${clauses.join(" OR ")}) LIMIT 3000`,
    params,
  );
}

export async function getCard(pid: number): Promise<CardRecord | null> {
  const db = await getDb();
  return db.getFirstAsync<CardRecord>(`${CARD_SELECT} WHERE c.pid = ?`, pid);
}

/** Other printings with the same name, newest set first, for fixing a scan. */
export async function otherPrintings(card: CardRecord): Promise<CardRecord[]> {
  const db = await getDb();
  return db.getAllAsync<CardRecord>(
    `${CARD_SELECT} WHERE c.game = ? AND c.norm = ? ORDER BY s.released DESC LIMIT 200`,
    card.game, card.norm,
  );
}

/** Text search by name for manual adds. */
export async function searchByName(games: GameKey[], query: string, limit = 60): Promise<CardRecord[]> {
  const db = await getDb();
  const g = games.map(() => "?").join(",");
  return db.getAllAsync<CardRecord>(
    `${CARD_SELECT} WHERE c.game IN (${g}) AND c.norm LIKE ? ORDER BY s.released DESC LIMIT ?`,
    [...games, `%${query}%`, limit],
  );
}

export type PriceData = Record<string, [number | null, number | null]>;

export async function getPrices(pids: number[]): Promise<Map<number, PriceData>> {
  const out = new Map<number, PriceData>();
  if (!pids.length) return out;
  const db = await getDb();
  for (let i = 0; i < pids.length; i += 500) {
    const chunk = pids.slice(i, i + 500);
    const rows = await db.getAllAsync<{ pid: number; data: string }>(
      `SELECT pid, data FROM prices WHERE pid IN (${chunk.map(() => "?").join(",")})`,
      chunk,
    );
    for (const r of rows) out.set(r.pid, JSON.parse(r.data));
  }
  return out;
}

export interface CollectionItem {
  id: number;
  pid: number;
  game: GameKey;
  finish: string;
  condition: string;
  qty: number;
  for_trade: number;
  for_sale: number;
  binder: string | null;
  added_at: string;
}

export async function addToCollection(items: Omit<CollectionItem, "id" | "added_at" | "for_trade" | "for_sale">[]) {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    for (const it of items) {
      // Same card, finish, condition and binder stacks into one row
      const existing = await db.getFirstAsync<{ id: number }>(
        "SELECT id FROM collection WHERE pid = ? AND finish = ? AND condition = ? AND IFNULL(binder,'') = IFNULL(?, '')",
        it.pid, it.finish, it.condition, it.binder,
      );
      if (existing) await db.runAsync("UPDATE collection SET qty = qty + ? WHERE id = ?", it.qty, existing.id);
      else
        await db.runAsync(
          "INSERT INTO collection (pid, game, finish, condition, qty, binder) VALUES (?, ?, ?, ?, ?, ?)",
          it.pid, it.game, it.finish, it.condition, it.qty, it.binder,
        );
    }
  });
}

export async function listCollection(): Promise<(CollectionItem & CardRecord)[]> {
  const db = await getDb();
  return db.getAllAsync(
    `SELECT col.*, c.name, c.norm, c.number, c.num_key AS numKey, c.rarity, c.scry,
            s.abbr AS setAbbr, s.name AS setName
     FROM collection col JOIN cards c ON c.pid = col.pid LEFT JOIN sets s ON s.id = c.set_id
     ORDER BY col.added_at DESC, col.id DESC`,
  );
}

export async function updateCollectionItem(id: number, patch: Partial<Pick<CollectionItem, "qty" | "for_trade" | "for_sale" | "finish" | "condition">>) {
  const db = await getDb();
  const keys = Object.keys(patch) as (keyof typeof patch)[];
  if (!keys.length) return;
  await db.runAsync(
    `UPDATE collection SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`,
    [...keys.map((k) => patch[k] as number | string), id],
  );
}

export async function removeCollectionItem(id: number) {
  const db = await getDb();
  await db.runAsync("DELETE FROM collection WHERE id = ?", id);
}

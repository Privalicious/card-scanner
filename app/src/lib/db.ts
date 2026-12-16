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
  // Art fingerprints for printings that share their text (Riftbound runes)
  `
  CREATE TABLE prints (pid INTEGER PRIMARY KEY, fp TEXT NOT NULL);
  `,
  // Magic colours and card type for filters; last week's prices for price movers
  `
  ALTER TABLE cards ADD COLUMN colors TEXT;
  ALTER TABLE cards ADD COLUMN ctype TEXT;
  CREATE TABLE moves (pid INTEGER NOT NULL, finish TEXT NOT NULL, prev REAL NOT NULL, PRIMARY KEY (pid, finish));
  `,
  // Want list, and every scan for history and undo
  `
  CREATE TABLE wants (
    pid INTEGER PRIMARY KEY, game TEXT NOT NULL, finish TEXT NOT NULL, qty INTEGER NOT NULL DEFAULT 1,
    added_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE scan_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, pid INTEGER NOT NULL, game TEXT NOT NULL,
    finish TEXT NOT NULL, condition TEXT NOT NULL, at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX scan_log_at ON scan_log (at);
  `,
  // Named binders; rules text, stats and legality per card (shared by reprints)
  `
  CREATE TABLE binders (name TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT (datetime('now')));
  INSERT OR IGNORE INTO binders (name) SELECT DISTINCT binder FROM collection WHERE binder IS NOT NULL AND binder <> '';
  CREATE TABLE details (game TEXT NOT NULL, idx INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (game, idx));
  CREATE TABLE card_details (pid INTEGER PRIMARY KEY, game TEXT NOT NULL, idx INTEGER NOT NULL);
  `,
  // What you paid per copy, for profit
  `
  ALTER TABLE collection ADD COLUMN paid REAL;
  `,
  // What the scanner read when a scan was corrected, exported to improve recognition
  `
  CREATE TABLE scan_reports (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL DEFAULT (datetime('now')), data TEXT NOT NULL);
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
  /** Magic only: WUBRG letters, "" for colourless */
  colors?: string | null;
  /** Magic only: main card type, e.g. Creature */
  ctype?: string | null;
}

const CARD_SELECT = `
  SELECT c.pid, c.game, c.name, c.norm, c.number, c.num_key AS numKey, c.rarity, c.scry, c.colors, c.ctype,
         s.abbr AS setAbbr, s.name AS setName, s.released
  FROM cards c LEFT JOIN sets s ON s.id = c.set_id`;

/**
 * Cards sharing a collector number or a name with what was read.
 * "precise" uses exact numbers and full names (fast, small); "loose" uses
 * 3-letter name prefixes to survive misreads and can match thousands of cards,
 * so the scanner only runs it when the precise lookup didn't find a good name.
 */
export async function findCandidates(
  games: GameKey[], numKeys: string[], prefixes: string[], mode: "precise" | "loose" | "both" = "both", setCodes: string[] = [],
): Promise<CardRecord[]> {
  if (!games.length || (!numKeys.length && !prefixes.length)) return [];
  const db = await getDb();
  const g = games.map(() => "?").join(",");
  const range = (p: string) => [p, p.slice(0, -1) + String.fromCharCode(p.charCodeAt(p.length - 1) + 1)];

  const query = async (keys: string[], prefs: string[], limit: number) => {
    const clauses: string[] = [];
    const params: (string | number)[] = [...games];
    if (keys.length) {
      clauses.push(`c.num_key IN (${keys.map(() => "?").join(",")})`);
      params.push(...keys);
    }
    for (const p of prefs) {
      clauses.push("(c.norm >= ? AND c.norm < ?)"); // index range scan, like LIKE 'p%'
      params.push(...range(p));
    }
    if (!clauses.length) return [];
    return db.getAllAsync<CardRecord>(
      `${CARD_SELECT} WHERE c.game IN (${g}) AND (${clauses.join(" OR ")}) LIMIT ${limit}`,
      params,
    );
  };

  // Precise: the full names read, plus cards with a matching number whose name starts
  // the same way (catches a misread later in the name). A bare number such as "2"
  // matches thousands of cards, so numbers alone are only used when no name was read.
  const names = prefixes.filter((p) => p.length > 3);
  const shorts = prefixes.filter((p) => p.length <= 3);
  let precise: CardRecord[] = [];
  if (mode !== "loose") {
    if (names.length || shorts.length) {
      const clauses: string[] = [];
      const params: (string | number)[] = [...games];
      for (const p of names) {
        clauses.push("(c.norm >= ? AND c.norm < ?)");
        params.push(...range(p));
      }
      if (numKeys.length) {
        // First letter + number: still selective, and survives a misread in the 2nd or 3rd letter
        for (const p of new Set(shorts.map((x) => x[0]))) {
          clauses.push(`(c.norm >= ? AND c.norm < ? AND c.num_key IN (${numKeys.map(() => "?").join(",")}))`);
          params.push(...range(p), ...numKeys);
        }
      }
      // Set code + number: finds the printing even when the name is in another language
      if (numKeys.length && setCodes.length) {
        clauses.push(`(UPPER(s.abbr) IN (${setCodes.map(() => "?").join(",")}) AND c.num_key IN (${numKeys.map(() => "?").join(",")}))`);
        params.push(...setCodes, ...numKeys);
      }
      if (clauses.length) {
        precise = await db.getAllAsync<CardRecord>(
          `${CARD_SELECT} WHERE c.game IN (${g}) AND (${clauses.join(" OR ")}) LIMIT 800`,
          params,
        );
      }
    } else {
      precise = await query(numKeys, [], 1500);
    }
  }
  const loose = mode === "precise" ? [] : await query([], prefixes.filter((p) => p.length <= 3), 1500);
  const seen = new Set(precise.map((c) => c.pid));
  return [...precise, ...loose.filter((c) => !seen.has(c.pid))];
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
  /** Price paid per copy, if entered */
  paid?: number | null;
}

export async function addToCollection(items: Omit<CollectionItem, "id" | "added_at" | "for_trade" | "for_sale" | "paid">[]) {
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

export async function updateCollectionItem(id: number, patch: Partial<Pick<CollectionItem, "qty" | "for_trade" | "for_sale" | "finish" | "condition" | "paid">>) {
  const db = await getDb();
  const keys = Object.keys(patch) as (keyof typeof patch)[];
  if (!keys.length) return;
  await db.runAsync(
    `UPDATE collection SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`,
    [...keys.map((k) => (patch[k] ?? null) as number | string | null), id],
  );
}

export async function removeCollectionItem(id: number) {
  const db = await getDb();
  await db.runAsync("DELETE FROM collection WHERE id = ?", id);
}

export interface SetSummary {
  id: number;
  game: GameKey;
  abbr: string;
  name: string;
  released: string;
  cards: number;
  /** How many different cards of the set you own */
  owned: number;
}

/** Every set of a game that has singles, newest first, with its card count. */
export async function listSets(game: GameKey): Promise<SetSummary[]> {
  const db = await getDb();
  return db.getAllAsync<SetSummary>(
    `SELECT s.id, s.game, s.abbr, s.name, s.released, COUNT(c.pid) AS cards,
            COUNT(o.pid) AS owned
     FROM sets s JOIN cards c ON c.set_id = s.id
     LEFT JOIN (SELECT DISTINCT pid FROM collection) o ON o.pid = c.pid
     WHERE s.game = ? GROUP BY s.id ORDER BY s.released DESC, s.name`,
    game,
  );
}

/** Every card id you own at least one of. */
export async function ownedPids(): Promise<Set<number>> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ pid: number }>("SELECT DISTINCT pid FROM collection");
  return new Set(rows.map((r) => r.pid));
}

/** Market price about a week ago, per finish, for cards that moved 5%+. */
export async function getMoves(pids: number[]): Promise<Map<number, Record<string, number>>> {
  const out = new Map<number, Record<string, number>>();
  if (!pids.length) return out;
  const db = await getDb();
  for (let i = 0; i < pids.length; i += 500) {
    const chunk = pids.slice(i, i + 500);
    const rows = await db.getAllAsync<{ pid: number; finish: string; prev: number }>(
      `SELECT pid, finish, prev FROM moves WHERE pid IN (${chunk.map(() => "?").join(",")})`,
      chunk,
    );
    for (const r of rows) out.set(r.pid, { ...out.get(r.pid), [r.finish]: r.prev });
  }
  return out;
}

/** Cards in a set, in collector-number order. */
export async function cardsInSet(setId: number): Promise<CardRecord[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<CardRecord>(`${CARD_SELECT} WHERE c.set_id = ?`, setId);
  const n = (x: string) => {
    const m = x.match(/\d+/);
    return m ? Number(m[0]) : Number.MAX_SAFE_INTEGER;
  };
  return rows.sort((a, b) => n(a.number) - n(b.number) || a.number.localeCompare(b.number) || a.name.localeCompare(b.name));
}

/** Art fingerprints of every printing in the same name family as `norm` (e.g. all "fury rune" prints). */
export async function printsInFamily(game: GameKey, norm: string): Promise<(CardRecord & { fp: string })[]> {
  const db = await getDb();
  const family = norm.split(" ").slice(0, 2).join(" ");
  return db.getAllAsync<CardRecord & { fp: string }>(
    `${CARD_SELECT.replace("SELECT", "SELECT p.fp,")} JOIN prints p ON p.pid = c.pid
     WHERE c.game = ? AND (c.norm = ? OR c.norm LIKE ?)`,
    game, family, `${family} %`,
  );
}

/** Every printing that shares this exact name, with its art fingerprint if one is stored. */
export async function familyCards(game: GameKey, norm: string): Promise<(CardRecord & { fp: string | null })[]> {
  const db = await getDb();
  return db.getAllAsync<CardRecord & { fp: string | null }>(
    `${CARD_SELECT.replace("SELECT", "SELECT p.fp,")} LEFT JOIN prints p ON p.pid = c.pid
     WHERE c.game = ? AND c.norm = ? LIMIT 40`,
    game, norm,
  );
}

export async function savePrint(pid: number, fp: number[]) {
  const db = await getDb();
  await db.runAsync("INSERT OR REPLACE INTO prints (pid, fp) VALUES (?, ?)", pid, JSON.stringify(fp));
}

export async function replacePrints(prints: Record<string, number[]>) {
  const db = await getDb();
  const entries = Object.entries(prints);
  await db.withTransactionAsync(async () => {
    await db.runAsync("DELETE FROM prints");
    for (let i = 0; i < entries.length; i += 200) {
      const chunk = entries.slice(i, i + 200);
      await db.runAsync(
        `INSERT OR REPLACE INTO prints (pid, fp) VALUES ${chunk.map(() => "(?,?)").join(",")}`,
        chunk.flatMap(([pid, fp]) => [Number(pid), JSON.stringify(fp)]),
      );
    }
  });
}

// ---- collection extras ----

/** Takes cards back out of the collection (undo of an add): lowers quantities, removing rows that reach 0. */
export async function removeFromCollection(items: { pid: number; finish: string; condition: string; qty: number; binder: string | null }[]) {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    for (const it of items) {
      const row = await db.getFirstAsync<{ id: number; qty: number }>(
        "SELECT id, qty FROM collection WHERE pid = ? AND finish = ? AND condition = ? AND IFNULL(binder,'') = IFNULL(?, '') ORDER BY id DESC",
        it.pid, it.finish, it.condition, it.binder,
      );
      if (!row) continue;
      if (row.qty > it.qty) await db.runAsync("UPDATE collection SET qty = qty - ? WHERE id = ?", it.qty, row.id);
      else await db.runAsync("DELETE FROM collection WHERE id = ?", row.id);
    }
  });
}

/** Total market value of what you own now, on each day prices were saved. */
export async function collectionValueHistory(): Promise<{ day: string; value: number }[]> {
  const db = await getDb();
  return db.getAllAsync<{ day: string; value: number }>(
    `SELECT ph.day AS day, SUM(IFNULL(ph.market, ph.low) * col.qty) AS value
     FROM collection col JOIN price_history ph ON ph.pid = col.pid AND ph.finish = col.finish
     GROUP BY ph.day ORDER BY ph.day`,
  );
}

/** Saves today's price for the cards you own (the daily sync does this too). */
export async function recordOwnedPrices() {
  const asOf = await getMeta("pricesAsOf");
  if (!asOf) return;
  const day = asOf.slice(0, 10);
  const db = await getDb();
  const rows = await db.getAllAsync<{ pid: number; data: string }>(
    "SELECT p.pid, p.data FROM prices p WHERE p.pid IN (SELECT DISTINCT pid FROM collection)",
  );
  await db.withTransactionAsync(async () => {
    for (const r of rows) {
      for (const [finish, [low, market]] of Object.entries(JSON.parse(r.data) as PriceData)) {
        await db.runAsync("INSERT OR IGNORE INTO price_history (pid, finish, day, market, low) VALUES (?,?,?,?,?)", r.pid, finish, day, market, low);
      }
    }
  });
}

export interface WantItem { pid: number; game: GameKey; finish: string; qty: number; added_at: string }

export async function addWant(pid: number, game: GameKey, finish: string) {
  const db = await getDb();
  await db.runAsync(
    "INSERT INTO wants (pid, game, finish, qty) VALUES (?,?,?,1) ON CONFLICT(pid) DO UPDATE SET qty = qty + 1, finish = excluded.finish",
    pid, game, finish,
  );
}

export async function listWants(): Promise<(WantItem & CardRecord)[]> {
  const db = await getDb();
  return db.getAllAsync(
    `SELECT w.*, c.name, c.norm, c.number, c.num_key AS numKey, c.rarity, c.scry, s.abbr AS setAbbr, s.name AS setName
     FROM wants w JOIN cards c ON c.pid = w.pid LEFT JOIN sets s ON s.id = c.set_id ORDER BY w.added_at DESC`,
  );
}

export async function updateWant(pid: number, qty: number) {
  const db = await getDb();
  if (qty <= 0) await db.runAsync("DELETE FROM wants WHERE pid = ?", pid);
  else await db.runAsync("UPDATE wants SET qty = ? WHERE pid = ?", qty, pid);
}

// ---- scan history ----

export async function logScans(items: { pid: number; game: GameKey; finish: string; condition: string }[]) {
  if (!items.length) return;
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO scan_log (pid, game, finish, condition) VALUES ${items.map(() => "(?,?,?,?)").join(",")}`,
    items.flatMap((i) => [i.pid, i.game, i.finish, i.condition]),
  );
  // Keep the last 2,000 scans
  await db.runAsync("DELETE FROM scan_log WHERE id <= (SELECT MAX(id) FROM scan_log) - 2000");
}

export interface ScanLogItem { id: number; pid: number; game: GameKey; finish: string; condition: string; at: string }

export async function listScanLog(limit = 300): Promise<(ScanLogItem & CardRecord)[]> {
  const db = await getDb();
  return db.getAllAsync(
    `SELECT l.id, l.pid, l.game, l.finish, l.condition, l.at, c.name, c.norm, c.number, c.num_key AS numKey, c.rarity, c.scry,
            s.abbr AS setAbbr, s.name AS setName, s.released
     FROM scan_log l JOIN cards c ON c.pid = l.pid LEFT JOIN sets s ON s.id = c.set_id
     ORDER BY l.id DESC LIMIT ?`,
    limit,
  );
}

// ---- binders ----

export interface Binder { name: string; cards: number; created_at: string }

/** Your binders with how many cards each holds, oldest first. */
export async function listBinders(): Promise<Binder[]> {
  const db = await getDb();
  return db.getAllAsync<Binder>(
    `SELECT b.name, b.created_at, IFNULL(SUM(c.qty), 0) AS cards
     FROM binders b LEFT JOIN collection c ON c.binder = b.name GROUP BY b.name ORDER BY b.created_at, b.name`,
  );
}

export async function createBinder(name: string) {
  const db = await getDb();
  await db.runAsync("INSERT OR IGNORE INTO binders (name) VALUES (?)", name.trim());
}

export async function renameBinder(from: string, to: string) {
  const db = await getDb();
  const name = to.trim();
  if (!name || name === from) return;
  await db.withTransactionAsync(async () => {
    await db.runAsync("INSERT OR IGNORE INTO binders (name, created_at) SELECT ?, created_at FROM binders WHERE name = ?", name, from);
    await db.runAsync("UPDATE collection SET binder = ? WHERE binder = ?", name, from);
    await db.runAsync("DELETE FROM binders WHERE name = ?", from);
  });
  await mergeDuplicateRows();
}

/** Deletes a binder; its cards stay in your collection, outside any binder. */
export async function deleteBinder(name: string) {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync("UPDATE collection SET binder = NULL WHERE binder = ?", name);
    await db.runAsync("DELETE FROM binders WHERE name = ?", name);
  });
  await mergeDuplicateRows();
}

/** Moves `qty` copies of a collection row into another binder (null = no binder). */
export async function moveToBinder(id: number, binder: string | null, qty?: number) {
  const db = await getDb();
  const row = await db.getFirstAsync<CollectionItem>("SELECT * FROM collection WHERE id = ?", id);
  if (!row) return;
  const n = Math.min(row.qty, qty ?? row.qty);
  await db.withTransactionAsync(async () => {
    if (n >= row.qty) await db.runAsync("UPDATE collection SET binder = ? WHERE id = ?", binder, id);
    else {
      await db.runAsync("UPDATE collection SET qty = qty - ? WHERE id = ?", n, id);
      await db.runAsync(
        "INSERT INTO collection (pid, game, finish, condition, qty, for_trade, for_sale, binder, added_at) VALUES (?,?,?,?,?,?,?,?,?)",
        row.pid, row.game, row.finish, row.condition, n, row.for_trade, row.for_sale, binder, row.added_at,
      );
    }
  });
  await mergeDuplicateRows();
}

/** Rows for the same card, finish, condition and binder become one (after moves and renames). */
async function mergeDuplicateRows() {
  const db = await getDb();
  const dups = await db.getAllAsync<{ keep: number; total: number; trade: number; sale: number; k: string }>(
    `SELECT MIN(id) AS keep, SUM(qty) AS total, MAX(for_trade) AS trade, MAX(for_sale) AS sale,
            pid || '|' || finish || '|' || condition || '|' || IFNULL(binder, '') AS k
     FROM collection GROUP BY k HAVING COUNT(*) > 1`,
  );
  if (!dups.length) return;
  await db.withTransactionAsync(async () => {
    for (const d of dups) {
      await db.runAsync(
        "DELETE FROM collection WHERE id <> ? AND pid || '|' || finish || '|' || condition || '|' || IFNULL(binder, '') = ?",
        d.keep, d.k,
      );
      await db.runAsync("UPDATE collection SET qty = ?, for_trade = ?, for_sale = ? WHERE id = ?", d.total, d.trade, d.sale, d.keep);
    }
  });
}

// ---- card details (rules text, stats, legality) ----

export interface CardDetails {
  /** Labelled fields, e.g. ["Text", "Flying"] */
  f: [string, string][];
  /** Magic: legality per format, as [format, "legal" | "not legal" | "banned" | "restricted"] */
  legal?: [string, string][];
}
export interface DetailsFile { formats?: string[]; entries: { f: [string, string][]; l?: string }[]; cards: [number, number][] }

const LEGAL_WORDS: Record<string, string> = { l: "legal", n: "not legal", b: "banned", r: "restricted" };

export async function replaceDetails(game: GameKey, file: DetailsFile) {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync("DELETE FROM details WHERE game = ?", game);
    await db.runAsync("DELETE FROM card_details WHERE game = ?", game);
    for (let i = 0; i < file.entries.length; i += 200) {
      const chunk = file.entries.slice(i, i + 200);
      await db.runAsync(
        `INSERT INTO details (game, idx, data) VALUES ${chunk.map(() => "(?,?,?)").join(",")}`,
        chunk.flatMap((e, j) => [game, i + j, JSON.stringify(e)]),
      );
    }
    for (let i = 0; i < file.cards.length; i += 300) {
      const chunk = file.cards.slice(i, i + 300);
      await db.runAsync(
        `INSERT OR REPLACE INTO card_details (pid, game, idx) VALUES ${chunk.map(() => "(?,?,?)").join(",")}`,
        chunk.flatMap(([pid, idx]) => [pid, game, idx]),
      );
    }
  });
  if (file.formats) await setMeta(`formats:${game}`, JSON.stringify(file.formats));
}

export async function getDetails(card: { pid: number; game: GameKey }): Promise<CardDetails | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ data: string }>(
    "SELECT d.data FROM card_details c JOIN details d ON d.game = c.game AND d.idx = c.idx WHERE c.pid = ?",
    card.pid,
  );
  if (!row) return null;
  const e = JSON.parse(row.data) as { f: [string, string][]; l?: string };
  const formats = e.l ? (JSON.parse((await getMeta(`formats:${card.game}`)) ?? "[]") as string[]) : [];
  return {
    f: e.f,
    legal: e.l ? formats.map((fmt, i) => [fmt, LEGAL_WORDS[e.l![i]] ?? "not legal"] as [string, string]) : undefined,
  };
}

/** How many cards and sets of each game are stored on the phone. */
export async function storedCounts(): Promise<Record<string, { cards: number; sets: number }>> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ game: string; cards: number; sets: number }>(
    "SELECT game, COUNT(*) AS cards, COUNT(DISTINCT set_id) AS sets FROM cards GROUP BY game",
  );
  return Object.fromEntries(rows.map((r) => [r.game, { cards: r.cards, sets: r.sets }]));
}

/** Saves one scan report (see lib/scanReport.ts); keeps the newest 500. */
export async function addScanReport(data: unknown): Promise<void> {
  const db = await getDb();
  await db.runAsync("INSERT INTO scan_reports (data) VALUES (?)", JSON.stringify(data));
  await db.runAsync("DELETE FROM scan_reports WHERE id <= (SELECT MAX(id) FROM scan_reports) - 500");
}

export async function countScanReports(): Promise<number> {
  const db = await getDb();
  return (await db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM scan_reports"))?.n ?? 0;
}

export async function listScanReports(): Promise<{ at: string; data: unknown }[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ at: string; data: string }>("SELECT at, data FROM scan_reports ORDER BY id");
  return rows.map((r) => ({ at: r.at, data: JSON.parse(r.data) }));
}

export async function clearScanReports(): Promise<void> {
  const db = await getDb();
  await db.runAsync("DELETE FROM scan_reports");
}

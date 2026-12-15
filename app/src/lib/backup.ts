import { getDb } from "./db";

/** Your own data: everything except the card catalog and prices, which download again from Settings. */
const TABLES = {
  collection: ["pid", "game", "finish", "condition", "qty", "for_trade", "for_sale", "binder", "added_at", "paid"],
  binders: ["name", "created_at"],
  wants: ["pid", "game", "finish", "qty", "added_at"],
  scan_log: ["pid", "game", "finish", "condition", "at"],
  price_history: ["pid", "finish", "day", "market", "low"],
} as const;
type Table = keyof typeof TABLES;

/** Settings worth carrying to a new phone; sync bookkeeping is left out so data downloads afresh. */
const META_KEYS = ["games", "theme", "feedback", "sellThreshold", "scanBinder", "trade"];

export const BACKUP_KIND = "card-scanner-backup";

export interface Backup {
  kind: typeof BACKUP_KIND;
  version: 1;
  made: string;
  meta: Record<string, string>;
  tables: Record<Table, unknown[][]>;
}

export async function makeBackup(): Promise<Backup> {
  const db = await getDb();
  const tables = {} as Record<Table, unknown[][]>;
  for (const [t, cols] of Object.entries(TABLES) as [Table, readonly string[]][]) {
    // price_history is kept only for cards you own, which is all the value chart needs
    const where = t === "price_history" ? " WHERE pid IN (SELECT pid FROM collection)" : "";
    const rows = await db.getAllAsync<Record<string, unknown>>(`SELECT ${cols.join(",")} FROM ${t}${where}`);
    tables[t] = rows.map((r) => cols.map((c) => r[c] ?? null));
  }
  const meta: Record<string, string> = {};
  for (const k of META_KEYS) {
    const row = await db.getFirstAsync<{ value: string }>("SELECT value FROM meta WHERE key = ?", k);
    if (row) meta[k] = row.value;
  }
  return { kind: BACKUP_KIND, version: 1, made: new Date().toISOString(), meta, tables };
}

/** Checks a parsed file and says what is in it, or throws a readable error. */
export function readBackup(json: unknown): { backup: Backup; summary: string } {
  const b = json as Backup;
  if (!b || b.kind !== BACKUP_KIND || b.version !== 1 || typeof b.tables !== "object") {
    throw new Error("That file isn't a Card Scanner backup.");
  }
  for (const [t, cols] of Object.entries(TABLES) as [Table, readonly string[]][]) {
    const rows = b.tables[t] ?? [];
    if (!Array.isArray(rows) || rows.some((r) => !Array.isArray(r) || r.length !== cols.length)) {
      throw new Error(`The backup's ${t.replace("_", " ")} looks damaged.`);
    }
  }
  const copies = (b.tables.collection ?? []).reduce((n, r) => n + (Number(r[4]) || 0), 0);
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const summary =
    `${copies} card${copies === 1 ? "" : "s"}, ${(b.tables.binders ?? []).length} binders, ` +
    `${(b.tables.wants ?? []).length} wanted, from ${new Date(b.made).toLocaleString()}`;
  return { backup: b, summary };
}

/** Replaces your collection, binders, wants, scan history and settings with the backup's, in one transaction. */
export async function restoreBackup(b: Backup) {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    for (const [t, cols] of Object.entries(TABLES) as [Table, readonly string[]][]) {
      await db.runAsync(`DELETE FROM ${t}`);
      const sql = `INSERT OR REPLACE INTO ${t} (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`;
      for (const r of b.tables[t] ?? []) await db.runAsync(sql, ...(r as (string | number | null)[]));
    }
    for (const [k, v] of Object.entries(b.meta ?? {})) {
      if (META_KEYS.includes(k) && typeof v === "string") {
        await db.runAsync("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", k, v);
      }
    }
  });
}

import { priceOf } from "./cards";
import type { CardRecord, CollectionItem, PriceData } from "./db";
import { GAME_LABELS } from "./sync";

const HEADER = ["Game", "Name", "Set code", "Set name", "Collector number", "Rarity", "Finish", "Foil", "Condition", "Quantity",
  "Price each (USD)", "Paid each (USD)", "For trade", "For sale", "Binder", "TCGplayer ID", "Scryfall ID", "Added"];

function cell(v: string | number | null | undefined): string {
  const s = v == null ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The collection as CSV, one row per stack of identical cards. */
export function collectionCsv(rows: (CollectionItem & CardRecord)[], prices: Map<number, PriceData>): string {
  const lines = [HEADER.join(",")];
  for (const r of rows) {
    const price = priceOf(prices.get(r.pid), r.finish);
    lines.push([
      GAME_LABELS[r.game], r.name, r.setAbbr, r.setName, r.number, r.rarity, r.finish, /foil/i.test(r.finish) ? "foil" : "normal",
      r.condition, r.qty, price == null ? "" : price.toFixed(2), r.paid == null ? "" : r.paid.toFixed(2), r.for_trade ? "yes" : "", r.for_sale ? "yes" : "", r.binder ?? "", r.pid,
      r.game === "mtg" && r.scry && !r.scry.startsWith("http") ? r.scry : "", r.added_at,
    ].map(cell).join(","));
  }
  return lines.join("\n") + "\n";
}

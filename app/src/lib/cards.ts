import type { PriceData } from "./db";

export const CONDITIONS = ["NM", "LP", "MP", "HP", "DMG"] as const;
export type Condition = (typeof CONDITIONS)[number];

const FOIL_ORDER = ["Foil", "Holofoil", "Reverse Holofoil", "1st Edition Holofoil", "Unlimited Holofoil"];
const NORMAL_ORDER = ["Normal", "1st Edition", "Unlimited", "Holofoil"];

/** Finishes TCGplayer prices for this card, e.g. Normal, Foil, Holofoil. */
export function finishesFor(prices: PriceData | undefined): string[] {
  return prices ? Object.keys(prices) : ["Normal"];
}

/** Picks the finish to record for a scan, given the foil switch on the scan screen. */
export function pickFinish(prices: PriceData | undefined, foil: boolean): string {
  const available = finishesFor(prices);
  const order = foil ? FOIL_ORDER : NORMAL_ORDER;
  return order.find((f) => available.includes(f)) ?? available[0] ?? (foil ? "Foil" : "Normal");
}

/** Market price, falling back to the lowest listing. */
export function priceOf(prices: PriceData | undefined, finish: string): number | null {
  const p = prices?.[finish];
  if (!p) return null;
  return p[1] ?? p[0] ?? null;
}

export function money(n: number | null | undefined): string {
  if (n == null) return "—";
  return n >= 1000 ? `$${Math.round(n).toLocaleString()}` : `$${n.toFixed(2)}`;
}

/**
 * Card picture. Magic uses Scryfall's image CDN (its API rejects Android's
 * default user agent, so the API's image redirect can't be used); everything
 * else, and any Magic card Scryfall lacks, uses TCGplayer's product image.
 */
/**
 * Picture sources for a card, best first. Magic: Scryfall, then TCGplayer.
 * Others: TCGplayer, then the backup picture from the daily data (Riot's art for Riftbound).
 */
export function imageUrls(card: { pid: number; scry?: string | null }, size: "small" | "large" = "small"): string[] {
  const tcg = tcgImageUrl(card.pid, size);
  const id = card.scry;
  if (!id) return [tcg];
  if (id.startsWith("https://")) {
    // Riot's CDN resizes on request; the full PNG is over 1 MB
    const sep = id.includes("?") ? "&" : "?";
    return [tcg, `${id}${sep}w=${size === "small" ? 200 : 500}&fm=jpg`];
  }
  return [`https://cards.scryfall.io/${size === "small" ? "small" : "normal"}/front/${id[0]}/${id[1]}/${id}.jpg`, tcg];
}

export function imageUrl(card: { pid: number; scry?: string | null }, size: "small" | "large" = "small"): string {
  return imageUrls(card, size)[0];
}

/** Scryfall refuses the phone's default web client name, so pictures are fetched with this one. */
export const IMAGE_HEADERS = { "User-Agent": "CardScanner/0.1" };

export function tcgImageUrl(pid: number, size: "small" | "large" = "small"): string {
  return `https://tcgplayer-cdn.tcgplayer.com/product/${pid}_${size === "small" ? "200w" : "400w"}.jpg`;
}

export function tcgplayerUrl(pid: number): string {
  return `https://www.tcgplayer.com/product/${pid}`;
}

const MTG_RARITY: Record<string, string> = { C: "Common", U: "Uncommon", R: "Rare", M: "Mythic", S: "Special", L: "Land", P: "Promo", T: "Token" };
const RARITY_ORDER = ["Common", "Uncommon", "Rare", "Mythic", "Holo Rare", "Double Rare", "Epic", "Ultra Rare", "Illustration Rare",
  "Special Illustration Rare", "Hyper Rare", "Secret Rare", "Showcase", "Special", "Promo", "Land", "Token"];

/** TCGplayer's rarity as a word (Magic uses single letters there). */
export function rarityLabel(game: string, rarity: string): string {
  return (game === "mtg" && MTG_RARITY[rarity]) || rarity;
}

/** Sort key for rarities: common first, unknown ones after the known ones. */
export function rarityRank(label: string): number {
  const i = RARITY_ORDER.indexOf(label);
  return i < 0 ? RARITY_ORDER.length : i;
}

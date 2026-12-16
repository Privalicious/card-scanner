// Japanese card names for Pokémon JP, so the scanner can read the Japanese name printed on the card.
//
// TCGplayer lists Japanese cards under English names only. TCGdex (https://tcgdex.dev, free API) has the
// Japanese names. Cards are paired by set code and collector number, which gives a dictionary from each
// Japanese name to the English name TCGplayer uses; the dictionary then works for every set, including
// ones TCGdex lacks, because the same Pokémon and trainer names recur.

import type { CardRow, SetRow } from "./build.ts";

const TCGDEX = "https://api.tcgdex.net/v2/ja";
const USER_AGENT = "card-scanner-data/0.1";

interface DexSet { id: string; cards: { localId: string; name: string }[] }

/** Number without leading zeros or the "/total" part: "003/165" -> "3" */
const numKey = (n: string) => n.split("/")[0].trim().toLowerCase().replace(/^([a-z]*)0*(\d)/, "$1$2");

/** TCGplayer's English name without the collector number it sometimes carries ("Bellsprout 001 078" -> "Bellsprout"). */
export function englishName(name: string, number: string): string {
  const parts = new Set(number.split("/").map((p) => p.trim().toLowerCase()).filter(Boolean).flatMap((p) => [p, numKey(p)]));
  return name.split(/\s+/).filter((t) => !parts.has(t.toLowerCase()) && !parts.has(numKey(t))).join(" ");
}

/** Japanese name as the scanner compares it: full-width letters made half-width, spaces removed. */
export function jpKey(s: string): string {
  return s.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
}

/** Pairs cards by set code + number and keeps, for each Japanese name, the English name seen most often. */
export function buildDictionary(sets: SetRow[], cards: CardRow[], dex: DexSet[]): Record<string, string> {
  const dexBySet = new Map(dex.map((d) => [d.id.toLowerCase(), new Map(d.cards.map((c) => [numKey(c.localId), c.name]))]));
  const abbrOf = new Map(sets.map((s) => [s[0], s[1].toLowerCase()]));
  const votes = new Map<string, Map<string, number>>();
  for (const [, name, setId, number] of cards) {
    const jp = dexBySet.get(abbrOf.get(setId) ?? "")?.get(numKey(number));
    if (!jp) continue;
    const key = jpKey(jp);
    const en = englishName(name, number);
    if (!key || !en) continue;
    const v = votes.get(key) ?? new Map<string, number>();
    v.set(en, (v.get(en) ?? 0) + 1);
    votes.set(key, v);
  }
  const out: Record<string, string> = {};
  for (const [jp, v] of votes) out[jp] = [...v.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0];
  return out;
}

export async function loadTcgdexSets(): Promise<DexSet[]> {
  const get = async (url: string) => {
    for (let i = 0; i < 4; i++) {
      try {
        const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
        if (res.ok) return res.json();
        if (res.status === 404) return null;
      } catch {
        // retry
      }
      await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
    return null;
  };
  const list = ((await get(`${TCGDEX}/sets`)) ?? []) as { id: string }[];
  const out: DexSet[] = [];
  for (let i = 0; i < list.length; i += 8) {
    const batch = await Promise.all(list.slice(i, i + 8).map((s) => get(`${TCGDEX}/sets/${encodeURIComponent(s.id)}`)));
    for (const s of batch) if (s?.cards) out.push({ id: s.id, cards: s.cards });
  }
  return out;
}

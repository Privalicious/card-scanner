import { getMeta } from "./db";
import type { RawLine } from "./ocrLayout";
import { similarity } from "./text";

/** Japanese card name -> the English name TCGplayer lists it under (from TCGdex, built in the daily data). */
let dict: Map<string, string> | null = null;
let keys: string[] = [];

const CJK = /[぀-ヿ㐀-鿿ｦ-ﾟ]/;
const CJK_ALL = /[぀-ヿ㐀-鿿ｦ-ﾟ]/g;

/** Same as jpKey in data/src/jpnames.ts: half-width letters, no spaces, lowercase. */
export function jpKey(s: string): string {
  return s.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
}

export function setJpNames(names: Record<string, string> | null) {
  dict = names ? new Map(Object.entries(names)) : null;
  // Longest first, so "リザードンex" wins over "リザードン" inside a line
  keys = names ? Object.keys(names).sort((a, b) => b.length - a.length) : [];
}

export async function loadJpNames(): Promise<boolean> {
  if (dict) return true;
  const v = await getMeta("jpNames");
  setJpNames(v ? (JSON.parse(v) as Record<string, string>) : null);
  return !!dict;
}

export const hasJpNames = () => !!dict?.size;

/** The English name for a Japanese line of text, or null. Tries an exact match, a name inside the line, then a close misread. */
export function englishFor(text: string): string | null {
  if (!dict || !CJK.test(text)) return null;
  const k = jpKey(text);
  const exact = dict.get(k);
  if (exact) return exact;
  // The name sits inside a longer line, e.g. "たねピカチュウHP70"
  for (const key of keys) {
    if (key.length >= 2 && (key.match(CJK_ALL)?.length ?? 0) >= 2 && k.includes(key)) return dict.get(key)!;
  }
  // A misread character or two
  if ((k.match(CJK_ALL)?.length ?? 0) < 3) return null;
  let best = 0, hit: string | null = null;
  for (const key of keys) {
    if (Math.abs(key.length - k.length) > 2) continue;
    const s = similarity(k, key);
    if (s > best) [best, hit] = [s, key];
  }
  return best >= 0.75 && hit ? dict.get(hit)! : null;
}

/** Replaces Japanese name lines with the English name, so the usual matching finds the card. */
export function translateLines(lines: RawLine[]): RawLine[] {
  if (!dict) return lines;
  return lines.map((l) => {
    const en = englishFor(l.text);
    return en ? { ...l, text: en } : l;
  });
}

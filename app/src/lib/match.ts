import { nameScore, normalize, numberKey } from "./text";

export type GameKey = "mtg" | "pokemon" | "riftbound" | "pokemonjp";

/** A line of recognized text with its vertical position (0 = top of photo, 1 = bottom). */
export interface OcrLine {
  text: string;
  y: number;
  /** Height of the line as a share of the photo height; bigger text is likelier the card name. */
  h?: number;
}

export interface Features {
  names: string[]; // normalized name candidates, best first
  numbers: { key: string; total?: string }[]; // collector numbers found
  setCodes: string[]; // uppercase tokens that may be set codes, e.g. FDN, OGN
  /** Names tried with a short last word cut off (a misread "ex"); they score a little lower than a full read */
  cuts?: string[];
  /** A type line, power/toughness or rules text was read: a playable card, not an Art Series card */
  rulesText?: boolean;
  /** "Art Series" / "Art Card" was read off the card */
  artSeries?: boolean;
}

export interface CandidateCard {
  pid: number;
  game: GameKey;
  name: string;
  norm: string;
  numKey: string;
  number: string;
  setAbbr: string;
  /** Set release date (YYYY-MM-DD); breaks ties toward the newest printing. */
  released?: string | null;
}

export interface Scored<C extends CandidateCard = CandidateCard> {
  card: C;
  score: number;
  /** How well the name alone matched, 0..1 */
  name: number;
  /** The text read off the card that gave that name match */
  read: string;
}

const NUM_FRACTION = /\b([A-Z]{0,4}\d{1,4}[a-z*★]?)\s*\/\s*([A-Z]{0,4}\d{1,4})\b/g;
const BARE_NUMBER = /^(?:[A-Z]{0,4})?\d{1,4}[a-z★]?$/;
const TYPE_LINE = /\b(creature|instant|sorcery|enchantment|artifact|planeswalker|battle)\b.*(—|-|$)/i;
const ART_CARD = /\bart card\b/;
const SET_TOKEN = /^[A-Z0-9]{2,5}$/;
// Words printed on cards that are never names.
const NOISE = new Set(
  [
    "basic", "stage 1", "stage 2", "trainer", "item", "supporter", "stadium", "energy", "hp",
    "creature", "instant", "sorcery", "enchantment", "artifact", "land", "legendary", "planeswalker",
    "unit", "spell", "gear", "rune", "battlefield", "legend", "champion", "illus", "illustrated by",
    "weakness", "resistance", "retreat", "ability", "evolves from", "tm", "en",
  ].map(normalize),
);

/**
 * A printed set code: all capitals (FDN, OGN, MH3), or letters and digits in any
 * case (Japanese Pokémon "sv8a", "m6a", "M7"). Plain lowercase words are rules text.
 */
export function isSetCode(tok: string): boolean {
  if (!SET_TOKEN.test(tok.toUpperCase()) || !/[A-Za-z]/.test(tok)) return false;
  if (/\d/.test(tok)) return tok.length >= 2 && /^[A-Za-z]/.test(tok);
  return tok.length >= 3 && tok === tok.toUpperCase();
}

export function extractFeatures(lines: OcrLine[]): Features {
  const names: { n: string; w: number }[] = [];
  const numbers: Features["numbers"] = [];
  const setCodes: string[] = [];
  const cuts = new Set<string>();
  let rulesText = false;
  let artSeries = false;

  for (const line of lines) {
    const text = line.text.trim();
    if (!text) continue;
    if (/\bart (series|card)\b/i.test(text)) artSeries = true;
    if (TYPE_LINE.test(text) || /^\*?\d{1,2}\*?\s*\/\s*\*?\d{1,2}\*?$/.test(text) || (text.match(/\b[a-z]{2,}\b/g) ?? []).length >= 4) {
      rulesText = true;
    }

    // Collector numbers like 006/017, 227*/221, TG05/TG30
    for (const m of text.matchAll(NUM_FRACTION)) {
      numbers.push({ key: numberKey(m[1]), total: numberKey(m[2]) });
    }
    // Bottom-of-card tokens: bare numbers (modern Magic "0249") and set codes.
    // Rules text sits low on the card too ("Swampcycling 2", "Draw 2 cards"), so lines that
    // read like sentences are skipped: the collector line is codes and numbers, not words.
    const words = (text.match(/\b[a-z]{3,}\b/g) ?? []).length;
    if (line.y > 0.6 && words < 2) {
      for (const tok of text.split(/[\s•·.|]+/)) {
        if (BARE_NUMBER.test(tok) && !text.includes("/")) numbers.push({ key: numberKey(tok) });
        else if (isSetCode(tok)) setCodes.push(tok.toUpperCase());
      }
    }

    // Name candidates: mostly letters, not too long, toward the top of the card
    if (/^illus/i.test(text)) continue; // artist credit
    // Hit points print beside Pokémon names, before or after the number ("HP220", "220 HP")
    const n = normalize(text.replace(/\bHP\s*\d+\b|\b\d+\s*HP\b/gi, "")).replace(/( \d+)+$/, "");
    const letters = n.replace(/[^a-z]/g, "").length;
    if (letters >= 3 && n.length <= 40 && letters / Math.max(1, n.replace(/ /g, "").length) > 0.8 && !NOISE.has(n)) {
      // Weight: bigger text is the strongest sign of a name; nearer the top helps a little
      // (Riftbound names sit mid-card, Magic and Pokémon names at the top)
      const w = (line.h ?? 0.03) * 20 + (1 - line.y) * 0.5;
      names.push({ n, w });
      // The stylised "ex" / "V" after a Pokémon name often reads as junk ("moltres cx", "moltres @"):
      // also try the name without a short last word
      const cut = n.replace(/ [a-z0-9]{1,2}$/, "");
      if (cut !== n && cut.replace(/[^a-z]/g, "").length >= 3) {
        names.push({ n: cut, w: w - 0.001 });
        cuts.add(cut);
      }
    }
  }

  names.sort((a, b) => b.w - a.w);
  return {
    names: [...new Set(names.map((x) => x.n))].slice(0, 8),
    numbers: dedupe(numbers, (x) => `${x.key}/${x.total ?? ""}`),
    setCodes: [...new Set(setCodes)],
    cuts: [...cuts],
    rulesText,
    artSeries,
  };
}

function dedupe<T>(xs: T[], key: (x: T) => string): T[] {
  const seen = new Set<string>();
  return xs.filter((x) => (seen.has(key(x)) ? false : (seen.add(key(x)), true)));
}

/**
 * Scores catalog candidates against what was read off the card.
 * Name carries most of the weight; collector number and set code pick the
 * exact printing among cards with the same name.
 */
export interface ScoreOptions {
  /** Pokémon ball-pattern printing the person said they are scanning ("master ball", "poke ball") */
  pattern?: string;
}

const PATTERN = /\b(poke ball|master ball|energy|love ball|friend ball|quick ball|dusk ball)( symbol)? pattern\b/;

export function scoreCandidates<C extends CandidateCard>(f: Features, cards: C[], opts: ScoreOptions = {}): Scored<C>[] {
  const out: Scored<C>[] = [];
  const names = cards.map((card) => {
    let name = 0;
    let read = "";
    for (const n of f.names) {
      const sc = nameScore(n, card.norm) - (f.cuts?.includes(n) ? 0.05 : 0);
      if (sc > name) [name, read] = [sc, n];
    }
    // Extra words in the catalog name cost a little each. Words that another line of the card
    // shows are not extra: "Khan, Engineered Evil" also prints "Sheoldred, the Apocalypse",
    // which TCGplayer appends to the name, so that card must not lose to "Khan … Art Card".
    if (read) {
      const tail = ` ${card.norm.split(" ").slice(read.split(" ").length).join(" ")} `;
      for (const n of f.names) {
        if (n !== read && n.replace(/[^a-z]/g, "").length >= 6 && tail.includes(` ${n} `)) {
          name = Math.min(1, name + n.split(" ").length * 0.02);
          break;
        }
      }
    }
    return { name, read };
  });
  // Did the name read off the card match any candidate well? (If not, it may be in another language.)
  const nameFound = names.some((x) => x.name >= 0.8);
  cards.forEach((card, i) => {
    const { name, read } = names[i];

    let num = 0;
    for (const x of f.numbers) {
      if (x.key === card.numKey) {
        // A lone number with no "/total" on a Pokémon card whose number has one is likely
        // attack damage or HP ("110"), not the collector number: half credit
        const loose = !x.total && card.game.startsWith("pokemon") && card.number.includes("/");
        num = Math.max(num, loose ? 0.4 : 0.8);
        const total = card.number.includes("/") ? numberKey(card.number.split("/")[1]) : undefined;
        if (x.total && total && x.total === total) num = 1;
      }
    }

    const set = f.setCodes.some((s) => s.toUpperCase() === card.setAbbr.toUpperCase()) ? 1 : 0;

    // Alternate-art printings (numbers like 001a, R01c, 227*) lose ties to the regular card
    const variant = /\d[a-z*★]+$/i.test(card.number.split("/")[0].trim()) ? 0.01 : 0;
    let score = name * 0.62 + num * 0.3 + set * 0.08 - variant;
    // Art Series cards share the card's name but print no rules text, type line or P/T
    if (ART_CARD.test(card.norm) && !f.artSeries && f.rulesText) score -= 0.06;
    // Ball-pattern printings print the same name and number as the plain card; the camera can't
    // tell them apart, so the pattern chosen on the scanner decides.
    const pat = card.norm.match(PATTERN)?.[1];
    if (opts.pattern) score += pat === opts.pattern ? 0.07 : pat ? -0.07 : 0;
    // Set code and collector number together name one printing, whatever the name reads as.
    // This is how cards in other languages are found: the name is foreign, the code and number are not.
    // Only when no candidate's name matches what was read: a clearly read name outranks a
    // stray number such as "Swampcycling 2" (the set code alone matches every card of that set).
    if (set && num && !nameFound) score = Math.max(score, 0.8 + name * 0.1 + (num - 0.8) * 0.25 - variant);
    out.push({ card, score, name, read });
  });
  return out.sort((a, b) => b.score - a.score || (b.card.released ?? "").localeCompare(a.card.released ?? ""));
}

/** Which parts of a card were read off it and agree with the card it was matched to. */
export function readChecks(f: Features, card: Pick<CandidateCard, "norm" | "numKey" | "setAbbr">) {
  return {
    name: f.names.some((n) => nameScore(n, card.norm) >= 0.8),
    number: f.numbers.some((x) => x.key === card.numKey),
    set: !!card.setAbbr && f.setCodes.some((s) => s.toUpperCase() === card.setAbbr.toUpperCase()),
  };
}

/**
 * The card's name is read clearly, even if the exact printing isn't known
 * (collector number too small to read, or several printings share it).
 * Live scanning adds such cards as the newest printing, marked for checking.
 */
export function isNameConfident(scored: Scored[]): boolean {
  if (!scored.length) return false;
  const [a] = scored;
  if (a.name < 0.86) return false;
  // Cards whose name starts the same way as the top pick ("Pikachu", "Pikachu V") are
  // the same card family as far as the camera can tell; only a different name is a rival.
  const k = a.read.split(" ").length;
  const head = (c: CandidateCard) => c.norm.split(" ").slice(0, k).join(" ");
  const rival = scored.find((x) => head(x.card) !== head(a.card));
  return !rival || a.name - rival.name >= 0.08;
}

/** The exact printing is trusted: the name reads well and it clearly beats the runner-up. */
export function isConfident(scored: Scored[]): boolean {
  if (!scored.length) return false;
  const [a, b] = scored;
  if (a.score < 0.72) return false;
  return !b || a.score - b.score >= 0.04 || a.card.norm === b.card.norm && a.score >= 0.9;
}

/** What to fetch from the card database for a set of features. */
export function lookupKeys(f: Features): { numKeys: string[]; prefixes: string[]; setCodes: string[] } {
  const prefixes = new Set<string>();
  for (const n of f.names.slice(0, 3)) {
    if (n.length < 3) continue;
    prefixes.add(n); // the full name read: finds that card and its variants even in crowded prefixes
    prefixes.add(n.slice(0, 3)); // the first letters: survives a misread later in the name
  }
  return { numKeys: [...new Set(f.numbers.map((x) => x.key))], prefixes: [...prefixes], setCodes: f.setCodes };
}

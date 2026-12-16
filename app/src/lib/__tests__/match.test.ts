import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { extractFeatures, isConfident, isNameConfident, lookupKeys, scoreCandidates, type CandidateCard, type GameKey } from "../match";
import { catalogNorm, numberKey } from "../text";

const card = (pid: number, name: string, number: string, setAbbr: string, game: GameKey = "pokemon"): CandidateCard => ({
  pid, game, name, norm: catalogNorm(name, number), number, numKey: numberKey(number), setAbbr,
});

describe("extractFeatures", () => {
  it("reads a Pokémon card: name at top, number at bottom", () => {
    const f = extractFeatures([
      { text: "BASIC", y: 0.04 },
      { text: "Pikachu", y: 0.06, h: 0.05 },
      { text: "60 HP", y: 0.06 },
      { text: "Thunder Shock 20", y: 0.6 },
      { text: "Illus. Mitsuhiro Arita 025/165 •", y: 0.95 },
    ]);
    expect(f.names[0]).toBe("pikachu");
    expect(f.numbers).toContainEqual({ key: "25", total: "165" });
  });

  it("reads a modern Magic card: bare number and set code at bottom-left", () => {
    const f = extractFeatures([
      { text: "Llanowar Elves", y: 0.05, h: 0.04 },
      { text: "Creature — Elf Druid", y: 0.57 },
      { text: "0227 C", y: 0.94 },
      { text: "FDN • EN", y: 0.96 },
    ]);
    expect(f.names[0]).toBe("llanowar elves");
    expect(f.numbers.map((n) => n.key)).toContain("227");
    expect(f.setCodes).toContain("FDN");
  });
});

describe("scoreCandidates", () => {
  const pool = [
    card(1, "Pikachu", "025/165", "MEW"),
    card(2, "Pikachu", "049/198", "SVI"),
    card(3, "Pichu", "024/165", "MEW"),
    card(4, "Mewtwo Star", "103/110", "HL"),
  ];

  it("uses the collector number to pick the right printing", () => {
    const f = extractFeatures([{ text: "Pikachu", y: 0.05 }, { text: "025/165", y: 0.95 }]);
    const s = scoreCandidates(f, pool);
    expect(s[0].card.pid).toBe(1);
    expect(isConfident(s)).toBe(true);
  });

  it("tolerates OCR mistakes in the name", () => {
    const f = extractFeatures([{ text: "Plkachu", y: 0.05 }, { text: "049/198", y: 0.95 }]);
    expect(scoreCandidates(f, pool)[0].card.pid).toBe(2);
  });

  it("matches a printed name against a catalog name with a variant suffix", () => {
    const f = extractFeatures([{ text: "Mewtwo", y: 0.05 }, { text: "103/110", y: 0.95 }]);
    expect(scoreCandidates(f, pool)[0].card.pid).toBe(4);
  });

  it("is not confident when nothing reads well", () => {
    const f = extractFeatures([{ text: "Blurry", y: 0.05 }]);
    expect(isConfident(scoreCandidates(f, pool))).toBe(false);
  });
});

// Simulated scans against the real catalogs, when downloaded to /tmp/cat
// (curl the *-catalog.json.gz files from the data-latest release).
const CAT = process.env.CATALOG_DIR ?? "/tmp/cat";
const games: GameKey[] = ["mtg", "pokemon", "riftbound"];
const haveCatalogs = games.every((g) => existsSync(`${CAT}/${g}.json.gz`));

(haveCatalogs ? describe : describe.skip)("simulated scans on the real catalogs", () => {
  // Deterministic pseudo-random numbers so the test is repeatable
  let seed = 42;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);

  function typo(s: string): string {
    if (s.length < 5 || rand() > 0.5) return s;
    const i = 1 + Math.floor(rand() * (s.length - 2));
    const swaps: Record<string, string> = { l: "1", i: "l", o: "0", e: "c", n: "m", a: "o" };
    return s.slice(0, i) + (swaps[s[i]] ?? s[i]) + s.slice(i + 1);
  }

  for (const game of games) {
    it(`finds the right card for most ${game} scans`, () => {
      const cat = JSON.parse(gunzipSync(readFileSync(`${CAT}/${game}.json.gz`)).toString());
      const sets = new Map<number, string>(cat.sets.map((s: any[]) => [s[0], s[1]]));
      const all: CandidateCard[] = cat.cards.map((r: any[]) => card(r[0], r[1], r[3], sets.get(r[2]) ?? "", game));
      const byNum = new Map<string, CandidateCard[]>();
      const byPrefix = new Map<string, CandidateCard[]>();
      for (const c of all) {
        (byNum.get(c.numKey) ?? byNum.set(c.numKey, []).get(c.numKey)!).push(c);
        const p = c.norm.slice(0, 3);
        (byPrefix.get(p) ?? byPrefix.set(p, []).get(p)!).push(c);
      }

      let right = 0, sameName = 0, confidentWrong = 0;
      const N = 400;
      for (let i = 0; i < N; i++) {
        const target = all[Math.floor(rand() * all.length)];
        const printed = target.norm; // what the card actually prints, roughly
        const num = game === "mtg" && !target.number.includes("/") ? target.number.padStart(4, "0") : target.number;
        const lines = [
          { text: typo(printed), y: 0.05, h: 0.045 },
          { text: game === "mtg" ? `${num} R` : num, y: 0.94 },
          { text: game === "pokemon" ? "Illus. Someone" : `${target.setAbbr} • EN`, y: 0.96 },
        ];
        const f = extractFeatures(lines);
        const { numKeys, prefixes } = lookupKeys(f);
        // Mirrors the app: precise lookup (full names, or short prefix + number), loose prefix only if needed
        const names = prefixes.filter((p) => p.length > 3);
        const shorts = prefixes.filter((p) => p.length <= 3);
        const cands = new Map<number, CandidateCard>();
        if (names.length || shorts.length) {
          for (const p of names) for (const c of byPrefix.get(p.slice(0, 3)) ?? []) if (c.norm.startsWith(p)) cands.set(c.pid, c);
          const letters = new Set(shorts.map((x) => x[0]));
          for (const k of numKeys) for (const c of byNum.get(k) ?? []) if (letters.has(c.norm[0])) cands.set(c.pid, c);
        } else for (const k of numKeys) for (const c of byNum.get(k) ?? []) cands.set(c.pid, c);
        let s = scoreCandidates(f, [...cands.values()]);
        if (!(s.length && (isConfident(s) || isNameConfident(s) || s[0].name >= 0.95))) {
          for (const p of shorts) for (const c of byPrefix.get(p) ?? []) cands.set(c.pid, c);
          s = scoreCandidates(f, [...cands.values()]);
        }
        const top = s[0]?.card;
        if (top?.pid === target.pid) right++;
        else if (top && top.norm === target.norm && top.numKey === target.numKey) sameName++;
        else { if (isConfident(s)) confidentWrong++; if (process.env.SHOW_MISSES) console.log(JSON.stringify({ want: [target.name, target.number, target.setAbbr], got: top && [top.name, top.number, top.setAbbr, s[0].score.toFixed(2)], f })); }
      }
      const rate = (right + sameName) / N;
      // eslint-disable-next-line no-console
      console.log(`${game}: exact ${right}/${N}, same name+number (other variant) ${sameName}, confidently wrong ${confidentWrong}`);
      expect(rate).toBeGreaterThan(0.85);
      expect(confidentWrong / N).toBeLessThan(0.05);
    });

    it(`adds the right card name for ${game} scans when the number can't be read`, () => {
      const cat = JSON.parse(gunzipSync(readFileSync(`${CAT}/${game}.json.gz`)).toString());
      const sets = new Map<number, [string, string]>(cat.sets.map((s: any[]) => [s[0], [s[1], s[3]]]));
      const all: CandidateCard[] = cat.cards.map((r: any[]) => ({
        ...card(r[0], r[1], r[3], sets.get(r[2])?.[0] ?? "", game),
        released: sets.get(r[2])?.[1],
      }));
      let added = 0, wrongName = 0;
      const N = 300;
      for (let i = 0; i < N; i++) {
        const target = all[Math.floor(rand() * all.length)];
        const f = extractFeatures([{ text: typo(target.norm), y: 0.05, h: 0.045 }, { text: "Some rules text here", y: 0.7 }]);
        const { prefixes } = lookupKeys(f);
        const cands = all.filter((c) => prefixes.some((p) => c.norm.startsWith(p)));
        const s = scoreCandidates(f, cands);
        if (isNameConfident(s)) {
          added++;
          if (s[0].card.norm !== target.norm) wrongName++;
        }
      }
      // eslint-disable-next-line no-console
      console.log(`${game} name-only: added ${added}/${N}, wrong name ${wrongName}`);
      expect(added / N).toBeGreaterThan(0.6);
      expect(wrongName / Math.max(1, added)).toBeLessThan(0.03);
    });
  }
});

describe("cards in other languages", () => {
  it("finds a German Magic card by its set code and collector number", () => {
    const f = extractFeatures([
      { text: "Llanowarelfen", y: 0.05, h: 0.04 },
      { text: "Kreatur — Elf, Druide", y: 0.57 },
      { text: "0227 C", y: 0.94 },
      { text: "FDN • DE", y: 0.96 },
    ]);
    const scored = scoreCandidates(f, [
      card(10, "Llanowar Elves", "0227", "FDN", "mtg"),
      card(11, "Llanowar Elves", "0262", "DMU", "mtg"),
      card(12, "Llanowar Wastes", "0227", "BRO", "mtg"),
    ]);
    expect(scored[0].card.pid).toBe(10);
    expect(isConfident(scored)).toBe(true);
  });

  it("reads a Japanese Pokémon set code and number even with no name read", () => {
    const f = extractFeatures([
      { text: "60 HP", y: 0.06 },
      { text: "m6a 037/128", y: 0.95 },
    ]);
    expect(f.setCodes).toContain("M6A");
    const scored = scoreCandidates(f, [
      card(20, "Pikachu", "037/128", "m6a", "pokemonjp"),
      card(21, "Eevee", "037/128", "m5", "pokemonjp"),
    ]);
    expect(scored[0].card.pid).toBe(20);
    expect(isConfident(scored)).toBe(true);
  });

  it("does not treat ordinary words in rules text as set codes", () => {
    const f = extractFeatures([{ text: "Draw one card and war ends", y: 0.8 }]);
    expect(f.setCodes).toEqual([]);
  });
});

describe("a stray number in rules text", () => {
  it("keeps the card whose name was read over another card of the set with that number", () => {
    // Rampaging Spiketail (LCI 116): "Swampcycling 2" sits low on the card; LCI #2 is a minigame insert
    const f = extractFeatures([
      { text: "Rampaging Spiketail", y: 0.03, h: 0.04 },
      { text: "Creature — Dinosaur", y: 0.55 },
      { text: "When Rampaging Spiketail enters the", y: 0.62 },
      { text: "Swampcycling 2 (2, Discard this card:", y: 0.8 },
      { text: "C 0116", y: 0.95 },
      { text: "LCI • EN John Tedrick", y: 0.98 },
    ]);
    expect(f.numbers.map((n) => n.key)).not.toContain("2");
    const scored = scoreCandidates(f, [
      card(30, "Rampaging Spiketail", "0116", "LCI", "mtg"),
      card(31, "Magic Minigame Booster Blitz", "2", "LCI", "mtg"),
    ]);
    expect(scored[0].card.pid).toBe(30);
    expect(isConfident(scored)).toBe(true);
  });

  it("still prefers the named card when the stray number gets through", () => {
    const f = { names: ["rampaging spiketail"], numbers: [{ key: "2" }], setCodes: ["LCI"] };
    const scored = scoreCandidates(f, [
      card(30, "Rampaging Spiketail", "0116", "LCI", "mtg"),
      card(31, "Magic Minigame Booster Blitz", "2", "LCI", "mtg"),
    ]);
    expect(scored[0].card.pid).toBe(30);
  });
});

describe("Art Series cards", () => {
  const pool = [
    card(728426, "Khan Engineered Evil Art Card", "49", "SDS", "mtg"),
    card(728434, "Khan Engineered Evil Art Card Gold Stamped Signature", "49", "SDS", "mtg"),
    card(706216, "Khan Engineered Evil Sheoldred the Apocalypse Borderless", "11", "SDS", "mtg"),
  ];
  const lines = [
    { text: "Khan, Engineered Evil", y: 0.05, h: 0.04 },
    { text: "Sheoldred, the Apocalypse", y: 0.09, h: 0.02 },
    { text: "Legendary Creature — Phyrexian Praetor", y: 0.58 },
    { text: "Deathtouch", y: 0.66 },
    { text: "Whenever you draw a card, you gain 2 life.", y: 0.7 },
    { text: "4/5", y: 0.88 },
  ];

  it("lose to the real card when rules text is read, even without the number", () => {
    expect(scoreCandidates(extractFeatures(lines), pool)[0].card.pid).toBe(706216);
  });

  it("lose to the real card on the name lines alone", () => {
    expect(scoreCandidates(extractFeatures(lines.slice(0, 2)), pool)[0].card.pid).toBe(706216);
  });

  it("still win when only the art card's own text is read", () => {
    const f = extractFeatures([{ text: "Khan, Engineered Evil", y: 0.9, h: 0.03 }, { text: "Art Series", y: 0.95 }]);
    expect(scoreCandidates(f, pool)[0].card.pid).toBe(728426);
  });
});

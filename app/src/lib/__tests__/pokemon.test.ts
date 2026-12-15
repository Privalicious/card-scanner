import { extractFeatures, isNameConfident, scoreCandidates, type CandidateCard } from "../match";
import { insideGuide, type RawLine } from "../ocrLayout";
import { catalogNorm, numberKey } from "../text";

const card = (pid: number, name: string, number: string, setAbbr: string, released = "2025-05-30"): CandidateCard => ({
  pid, game: "pokemon", name, norm: catalogNorm(name, number), number, numKey: numberKey(number), setAbbr, released,
});

describe("Pokémon names", () => {
  it("drops hit points printed before the number", () => {
    const f = extractFeatures([
      { text: "Team Rocket's Moltres ex HP220", y: 0.04, h: 0.04 },
      { text: "Evil Incineration", y: 0.6, h: 0.03 },
    ]);
    expect(f.names[0]).toBe("team rockets moltres ex");
  });

  it("matches a name whose stylised ex was misread", () => {
    const pool = [card(1, "Team Rockets Moltres ex", "031/182", "DRI"), card(2, "Team Rockets Mewtwo ex", "081/182", "DRI")];
    const f = extractFeatures([{ text: "Team Rocket's Moltres cx", y: 0.04, h: 0.04 }]);
    const [top] = scoreCandidates(f, pool);
    expect(top.card.pid).toBe(1);
    expect(top.name).toBeGreaterThan(0.95);
  });
});

describe("Ball-pattern printings", () => {
  const pool = [
    card(1, "Exeggcute", "001/131", "PRE"),
    card(2, "Exeggcute Poke Ball Pattern", "001/131", "PRE"),
    card(3, "Exeggcute Master Ball Pattern", "001/131", "PRE"),
  ];
  const f = extractFeatures([
    { text: "Exeggcute", y: 0.04, h: 0.04 },
    { text: "PRE EN 001/131", y: 0.97, h: 0.015 },
  ]);

  it("picks the plain card when no pattern is chosen", () => {
    expect(scoreCandidates(f, pool)[0].card.pid).toBe(1);
  });

  it("picks the pattern chosen on the scanner", () => {
    expect(scoreCandidates(f, pool, { pattern: "master ball" })[0].card.pid).toBe(3);
    expect(scoreCandidates(f, pool, { pattern: "poke ball" })[0].card.pid).toBe(2);
  });

  it("treats the patterns as the same card name", () => {
    expect(isNameConfident(scoreCandidates(f, pool, { pattern: "master ball" }))).toBe(true);
  });
});

describe("Text outside the card guide", () => {
  // Portrait phone: a 1920x1080 frame turned sideways shows upright as 1080x1920, scaled to a 360x640 view
  const guide = { x: 90, y: 160, width: 180, height: 252, viewW: 360, viewH: 640 };
  const line = (text: string, vx: number, vy: number): RawLine => ({ text, x: vx * 3 - 60, y: vy * 3 - 15, width: 120, height: 30 });

  it("drops lines far from the card", () => {
    const lines = [line("ASDF keyboard", 180, 40), line("Pikachu", 180, 180), line("SVI EN 063/198", 180, 400)];
    const kept = insideGuide(lines, 1920, 1080, "right", guide);
    expect(kept.map((l) => l.text)).toEqual(["Pikachu", "SVI EN 063/198"]);
  });

  it("keeps everything when too little is inside", () => {
    const lines = [line("ASDF", 180, 40), line("Pikachu", 180, 180)];
    expect(insideGuide(lines, 1920, 1080, "right", guide)).toHaveLength(2);
  });
});

import { readChecks } from "../match";
test("readChecks says which parts of the card were read", () => {
  const f = { names: ["moltres ex"], numbers: [{ key: "196" }], setCodes: ["DRI"] };
  expect(readChecks(f, { norm: "team rockets moltres ex", numKey: "196", setAbbr: "DRI" })).toEqual({ name: false, number: true, set: true });
  expect(readChecks({ ...f, names: ["team rockets moltres ex"] }, { norm: "team rockets moltres ex", numKey: "9", setAbbr: "SV10" })).toEqual({ name: true, number: false, set: false });
});

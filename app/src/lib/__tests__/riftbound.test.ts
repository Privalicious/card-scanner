import { extractFeatures, isConfident, isNameConfident, scoreCandidates, type CandidateCard } from "../match";
import { catalogNorm, numberKey } from "../text";

const card = (pid: number, name: string, number: string, setAbbr: string, released = "2025-10-31"): CandidateCard => ({
  pid, game: "riftbound", name, norm: catalogNorm(name, number), number, numKey: numberKey(number), setAbbr, released,
});

// Line positions and heights as fractions of the card, measured from real card images
const unitLines = [
  { text: "5", y: 0.08, h: 0.06 },
  { text: "5", y: 0.08, h: 0.06 },
  { text: "UNIT NOXUS DRAGON", y: 0.53, h: 0.025 },
  { text: "Blazing Scorcher", y: 0.6, h: 0.045 },
  { text: "ACCELERATE (You may pay as an additional", y: 0.77, h: 0.03 },
  { text: "cost to have me enter ready.)", y: 0.8, h: 0.03 },
  { text: "OGN • 001/298", y: 0.97, h: 0.015 },
  { text: "Envar Studio • ©2025RGI", y: 0.97, h: 0.015 },
];
const runeLines = [
  { text: "RUNE", y: 0.64, h: 0.025 },
  { text: "Fury Rune", y: 0.7, h: 0.045 },
  { text: "RAD • R01 • EN", y: 0.97, h: 0.015 },
  { text: "Greg Ghielmetti & Leah Chen • ©2026RGI", y: 0.97, h: 0.015 },
];

const pool = [
  card(1, "Blazing Scorcher", "001/298", "OGN"),
  card(2, "Blazing Scorcher Showcase", "001a/298", "OGN"),
  card(3, "Blade Dancer", "002/298", "OGN"),
  card(10, "Fury Rune", "R01", "RAD", "2026-05-01"),
  card(11, "Fury Rune R01a", "R01a", "RAD", "2026-05-01"),
  card(12, "Fury Rune R01c", "R01c", "GRFT", "2026-12-04"),
  card(13, "Calm Rune", "R02", "RAD", "2026-05-01"),
  card(14, "Fury Rune", "R01", "OGN"),
];

describe("Riftbound layout", () => {
  it("finds the unit's name in the middle of the card and its number", () => {
    const f = extractFeatures(unitLines);
    expect(f.names).toContain("blazing scorcher");
    expect(f.numbers).toContainEqual({ key: "1", total: "298" });
    const s = scoreCandidates(f, pool);
    expect(s[0].card.pid).toBe(1);
    expect(isConfident(s)).toBe(true);
  });

  it("reads a rune's name and R-number and picks the right set", () => {
    const f = extractFeatures(runeLines);
    expect(f.names).toContain("fury rune");
    expect(f.numbers.map((n) => n.key)).toContain("r1");
    expect(f.setCodes).toContain("RAD");
    const s = scoreCandidates(f, pool);
    expect(s[0].card.pid).toBe(10);
    expect(isConfident(s) || isNameConfident(s)).toBe(true);
  });

  it("still names a rune when the tiny number is unreadable, preferring the regular art", () => {
    const f = extractFeatures(runeLines.slice(0, 2));
    const s = scoreCandidates(f, pool);
    expect(s[0].card.norm).toBe("fury rune");
    expect(s[0].card.number).toBe("R01");
    expect(isNameConfident(s)).toBe(true);
  });
});

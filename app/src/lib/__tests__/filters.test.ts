import { applyFilters, DEFAULT_FILTERS, rarityCounts } from "../filters";
import type { CardRecord, PriceData } from "../db";

const card = (pid: number, number: string, rarity: string, colors: string | null = null, ctype: string | null = null): CardRecord => ({
  pid, game: "mtg", name: `Card ${pid}`, norm: `card ${pid}`, numKey: number, number, setAbbr: "TST", setName: "Test", rarity, scry: null, colors, ctype,
});
const cards = [card(1, "3", "Rare", "R", "Creature"), card(2, "1", "Common", "WU", "Instant"), card(3, "2", "Mythic", "", "Artifact"), card(4, "10", "Common", "G", "Land")];
const prices = new Map<number, PriceData>([
  [1, { Normal: [1, 5], Foil: [2, 9] }],
  [2, { Normal: [0.1, 0.2] }],
  [3, { Normal: [20, 25] }],
]);
const owned = new Set([2]);
const moves = new Map([[1, { Normal: 4 }], [3, { Normal: 30 }]]);
const run = (f: Partial<typeof DEFAULT_FILTERS>) => applyFilters(cards, prices, owned, moves, { ...DEFAULT_FILTERS, ...f }).map((r) => r.card.pid);

test("collector number order by default", () => expect(run({})).toEqual([2, 3, 1, 4]));
test("price sorts put unpriced cards last", () => {
  expect(run({ sort: "high" })).toEqual([3, 1, 2, 4]);
  expect(run({ sort: "low" })).toEqual([2, 1, 3, 4]);
});
test("rarity, owned and missing", () => {
  expect(run({ rarities: ["Common"] })).toEqual([2, 4]);
  expect(run({ show: "owned" })).toEqual([2]);
  expect(run({ show: "missing" })).toEqual([3, 1, 4]);
});
test("price range and foil", () => {
  expect(run({ min: 1, max: 10 })).toEqual([1]);
  expect(run({ foil: true })).toEqual([1]);
});
test("magic colours and types", () => {
  expect(run({ colors: ["M"] })).toEqual([2]);
  expect(run({ colors: ["C"] })).toEqual([3]);
  expect(run({ colors: ["R", "G"] })).toEqual([1, 4]);
  expect(run({ types: ["Land", "Instant"] })).toEqual([2, 4]);
});
test("movers", () => {
  expect(run({ sort: "gainers" })).toEqual([1]);
  expect(run({ sort: "losers" })).toEqual([3]);
});
test("rarity counts", () => expect(rarityCounts(cards)[0]).toEqual(["Common", 2, "Common"]));

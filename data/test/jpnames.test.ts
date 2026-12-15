import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDictionary, englishName, jpKey } from "../src/jpnames.ts";

test("English names lose the collector number TCGplayer adds", () => {
  assert.equal(englishName("Bellsprout 001 078", "001/078"), "Bellsprout");
  assert.equal(englishName("Venusaur ex", "003/165"), "Venusaur ex");
});

test("Japanese names pair with English by set and number, most common wins", () => {
  const sets = [[1, "SV2a", "151", "2023-06-16"], [2, "SV1S", "Scarlet ex", "2023-01-20"]] as any;
  const cards = [[10, "Venusaur ex", 1, "003/165", "RR", null], [11, "Pikachu 025 165", 1, "025/165", "C", null], [12, "Pikachu", 2, "040/078", "C", null]] as any;
  const dex = [
    { id: "SV2a", cards: [{ localId: "003", name: "フシギバナex" }, { localId: "025", name: "ピカチュウ" }] },
    { id: "SV1S", cards: [{ localId: "040", name: "ピカチュウ" }] },
  ];
  assert.deepEqual(buildDictionary(sets, cards, dex), { "フシギバナex": "Venusaur ex", "ピカチュウ": "Pikachu" });
  assert.equal(jpKey("フシギバナ ｅｘ"), "フシギバナex");
});

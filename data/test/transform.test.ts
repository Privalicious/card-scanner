import { test } from "node:test";
import assert from "node:assert/strict";
import { computeMoves, isSingle, mtgInfo, releaseDatesOf, riftImageFor, toCardRow, toPriceEntries } from "../src/build.ts";

const card = {
  productId: 652771,
  name: "Blazing Scorcher",
  cleanName: "Blazing Scorcher",
  groupId: 24344,
  extendedData: [
    { name: "Rarity", value: "Common" },
    { name: "Number", value: "001/298" },
  ],
};
const sealed = { productId: 1, name: "Booster Box", cleanName: "Booster Box", groupId: 24344, extendedData: [] };

test("singles are products with a collector number or a rarity", () => {
  assert.equal(isSingle(card), true);
  assert.equal(isSingle(sealed), false);
  // Alpha cards on TCGplayer have a rarity but no collector number
  assert.equal(isSingle({ ...card, extendedData: [{ name: "Rarity", value: "R" }] }), true);
});

test("card row carries name, set, number, rarity and scryfall id", () => {
  assert.deepEqual(toCardRow(card), [652771, "Blazing Scorcher", 24344, "001/298", "Common", null]);
  assert.equal(toCardRow(card, new Map([[652771, "abc"]]))[5], "abc");
});

test("prices keep low and market per finish, rounded, for kept cards only", () => {
  const out = toPriceEntries(
    [
      { productId: 652771, lowPrice: 0.104, midPrice: 1, marketPrice: 0.256, subTypeName: "Normal" },
      { productId: 652771, lowPrice: 1.5, midPrice: 2, marketPrice: null, subTypeName: "Foil" },
      { productId: 652771, lowPrice: null, midPrice: null, marketPrice: null, subTypeName: "Etched" },
      { productId: 1, lowPrice: 90, midPrice: 90, marketPrice: 95, subTypeName: "Normal" },
    ],
    new Set([652771]),
  );
  assert.deepEqual(out, { "652771": { Normal: [0.1, 0.26], Foil: [1.5, null] } });
});

test("sets without a real release date borrow the previous set's date", () => {
  const m = releaseDatesOf([
    { groupId: 10, publishedOn: "2004-05-01T00:00:00" },
    { groupId: 12, publishedOn: "2026-12-14T20:00:06.3472249Z" },
    { groupId: 20, publishedOn: "2010-02-01T00:00:00" },
    { groupId: 5, publishedOn: "2026-12-14T20:00:06.3472249Z" },
  ]);
  assert.equal(m.get(10), "2004-05-01");
  assert.equal(m.get(12), "2004-05-01");
  assert.equal(m.get(20), "2010-02-01");
  assert.equal(m.get(5), "2004-05-01");
});

test("riftbound pictures fall back to the card with the longest matching name", () => {
  const images = {
    byId: new Map([[1, "https://x/own.png"]]),
    byName: new Map([["jinx loose cannon", "https://x/jinx.png"], ["jinx", "https://x/other.png"]]),
  };
  assert.equal(riftImageFor(1, "Anything", images), "https://x/own.png");
  assert.equal(riftImageFor(2, "Jinx Loose Cannon Metal Prize Wall", images), "https://x/jinx.png");
  assert.equal(riftImageFor(3, "Sprite Buff", images), null);
});

test("magic colours and main type come from the front face", () => {
  assert.deepEqual(mtgInfo({ colors: ["W", "U"], type_line: "Artifact Creature — Golem" }), { colors: "WU", type: "Creature" });
  assert.deepEqual(mtgInfo({ card_faces: [{ colors: ["G"], type_line: "Land — Forest" }, { type_line: "Sorcery" }] }), { colors: "G", type: "Land" });
  assert.deepEqual(mtgInfo({ colors: [], type_line: "Token Creature — Spirit", layout: "token" }), { colors: "", type: "Token" });
});

test("price movers keep cards worth $1+ that moved 5% or more", () => {
  const now = { "1": { Normal: [1, 12] as [number, number] }, "2": { Normal: [1, 10.2] as [number, number] }, "3": { Normal: [0.1, 0.5] as [number, number] } };
  const old = { "1": { Normal: [1, 10] as [number, number] }, "2": { Normal: [1, 10] as [number, number] }, "3": { Normal: [0.1, 0.2] as [number, number] } };
  assert.deepEqual(computeMoves(now, old), { "1": { Normal: 10 } });
});

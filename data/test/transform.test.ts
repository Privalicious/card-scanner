import { test } from "node:test";
import assert from "node:assert/strict";
import { computeMoves, detailFromProduct, mtgDetail, packDetails, isSingle, mtgInfo, releaseDatesOf, riftImageFor, toCardRow, toPriceEntries } from "../src/build.ts";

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

test("TCGplayer card text loses its HTML and keeps line breaks", () => {
  const p = { ...card, extendedData: [
    { name: "Rarity", value: "Common" },
    { name: "Attack 1", value: "[G] Fade Out (10)<br> Put this Pok&eacute;mon <b>and</b> all attached cards &amp; more." },
    { name: "RetreatCost", value: "1" },
    { name: "Flavor Text", value: "Not shown" },
  ] };
  const d = detailFromProduct(p)!;
  assert.deepEqual(d.f, [
    ["Attack 1", "[G] Fade Out (10)\nPut this Pokémon and all attached cards & more."],
    ["Retreat Cost", "1"],
  ]);
  assert.equal(detailFromProduct(sealed), null);
});

test("Magic details list each face and a legality letter per format", () => {
  const d = mtgDetail({
    card_faces: [
      { name: "Delver of Secrets", mana_cost: "{U}", type_line: "Creature — Human Wizard", oracle_text: "Transform it.", power: "1", toughness: "1" },
      { name: "Insectile Aberration", type_line: "Creature — Human Insect", oracle_text: "Flying", power: "3", toughness: "2" },
    ],
    legalities: { standard: "not_legal", pioneer: "not_legal", modern: "legal", legacy: "legal", vintage: "legal", commander: "legal", pauper: "legal" },
  });
  assert.equal(d.f[0][1], "Delver of Secrets");
  assert.deepEqual(d.f.find((x) => x[0] === "Power/Toughness"), ["Power/Toughness", "1/1"]);
  assert.equal(d.f.filter((x) => x[0] === "Face").length, 2);
  assert.equal(d.l, "nnlllll");
  assert.equal(mtgDetail({ name: "X", legalities: { vintage: "restricted", legacy: "banned" } }).l, "nnnbrnn");
});

test("reprints with the same details share one entry", () => {
  const a = { f: [["Text", "Flying"]] as [string, string][] };
  const packed = packDetails("pokemon", "now", new Map([[1, a], [2, { ...a }], [3, { f: [["Text", "Haste"]] as [string, string][] }]]));
  assert.equal(packed.entries.length, 2);
  assert.deepEqual(packed.cards, [[1, 0], [2, 0], [3, 1]]);
  assert.equal(packed.formats, undefined);
});

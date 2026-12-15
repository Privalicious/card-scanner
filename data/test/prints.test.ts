import { test } from "node:test";
import assert from "node:assert/strict";
import { fingerprint, needsPrint, GRID_W, GRID_H } from "../src/prints.ts";

test("fingerprint averages a solid image to its colour", () => {
  const w = 60, h = 80;
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([200, 30, 40, 255], i * 4);
  const fp = fingerprint(data, w, h);
  assert.equal(fp.length, GRID_W * GRID_H * 3);
  assert.deepEqual(fp.slice(0, 3), [200, 30, 40]);
});

test("fingerprint keeps top and bottom apart", () => {
  const w = 60, h = 80;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(y < h / 2 ? [255, 0, 0, 255] : [0, 0, 255, 255], (y * w + x) * 4);
  const fp = fingerprint(data, w, h);
  assert.deepEqual(fp.slice(0, 3), [255, 0, 0]);
  assert.deepEqual(fp.slice(-3), [0, 0, 255]);
});

test("runes need prints, other cards don't", () => {
  assert.equal(needsPrint("riftbound", "Fury Rune R01a"), true);
  assert.equal(needsPrint("riftbound", "Runeblade Anvil"), false);
  assert.equal(needsPrint("mtg", "Rune of Speed"), false);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { addDay, splitMarket, shardOf, type HistShard } from "../src/history.ts";

const m = (pid: string, price: number) => new Map([[pid, { Normal: price }]]);
const add = (d: Date, n: number) => new Date(d.getTime() + n * 86400e3).toISOString().slice(0, 10);

test("weekly points, with the newest point following today", () => {
  const h: HistShard = { game: "mtg", shard: 0, days: [], p: {} };
  const t0 = new Date("2026-01-01T00:00:00Z");
  addDay(h, add(t0, 0), m("32", 1));
  addDay(h, add(t0, 7), m("32", 2));
  addDay(h, add(t0, 8), m("32", 3)); // new live point after a week-apart pair
  addDay(h, add(t0, 9), m("32", 4)); // replaces it
  assert.deepEqual(h.days, ["2026-01-01", "2026-01-08", "2026-01-10"]);
  assert.deepEqual(h.p["32"].Normal, [1, 2, 4]);
  addDay(h, add(t0, 15), m("64", 9)); // a week after 01-08: still replaces; 32 had no price that day
  assert.deepEqual(h.days, ["2026-01-01", "2026-01-08", "2026-01-16"]);
  addDay(h, add(t0, 16), m("32", 5)); // 01-16 is 8 days after 01-08, so this is a new point
  assert.deepEqual(h.days, ["2026-01-01", "2026-01-08", "2026-01-16", "2026-01-17"]);
  assert.deepEqual(h.p["32"].Normal, [1, 2, null, 5]);
  assert.deepEqual(h.p["64"].Normal, [null, null, 9, null]);
});

test("keeps at most 53 points and drops cards with no prices left", () => {
  const h: HistShard = { game: "mtg", shard: 0, days: [], p: {} };
  const t0 = new Date("2025-01-01T00:00:00Z");
  addDay(h, add(t0, 0), m("1", 1));
  for (let w = 1; w <= 60; w++) addDay(h, add(t0, 7 * w), m("2", w));
  assert.equal(h.days.length, 53);
  assert.equal(h.p["1"], undefined);
  assert.equal(h.p["2"].Normal.length, 53);
});

test("splits market prices by shard", () => {
  const s = splitMarket({ "33": { Normal: [0.1, 0.2], Foil: [1, null] }, "1": { Normal: [null, null] } });
  assert.deepEqual([...s.keys()], [shardOf(33)]);
  assert.deepEqual(s.get(1)!.get("33"), { Normal: 0.2 });
});

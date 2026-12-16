import type { PriceData } from "../db";
import { tradeTotals, type TradeItem } from "../trade";

const item = (key: string, pid: number, qty = 1, finish = "Normal"): TradeItem => ({ key, pid, finish, condition: "NM", qty });

test("trade totals use market price by default and lowest listing on request", () => {
  const prices = new Map<number, PriceData>([
    [1, { Normal: [4, 5] }],
    [2, { Normal: [1.5, 2.25] }],
    [3, { Foil: [null, 10] }],
  ]);
  const trade = { give: [item("a", 1, 2)], get: [item("b", 2), item("c", 3, 1, "Foil")] };
  const m = tradeTotals(trade, prices, "market");
  expect(m.give).toBe(10); // 2 × $5
  expect(m.get).toBe(12.25); // $2.25 + $10
  const l = tradeTotals(trade, prices, "low");
  expect(l.give).toBe(8); // 2 × $4
  expect(l.get).toBe(11.5); // $1.50 + $10 (no low listing, falls back to market)
  expect(m.missing).toBe(0);
});

test("cards without a price count as zero and are reported", () => {
  const t = tradeTotals({ give: [item("a", 9)], get: [] }, new Map(), "market");
  expect(t.give).toBe(0);
  expect(t.missing).toBe(1);
  expect(t.each.get("a")).toBeNull();
});

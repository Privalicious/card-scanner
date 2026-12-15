import { parsePrice, profitOf } from "../profit";

describe("profit", () => {
  it("counts only cards with a price paid, per copy", () => {
    const rows = [
      { qty: 2, paid: 5, now: 8 }, // paid 10, worth 16
      { qty: 1, paid: 20, now: 12.5 }, // paid 20, worth 12.50
      { qty: 3, paid: null, now: 100 }, // not counted
    ];
    const p = profitOf(rows, (r) => r.now);
    expect(p.copies).toBe(3);
    expect(p.paid).toBe(30);
    expect(p.worth).toBeCloseTo(28.5);
    expect(p.gain).toBeCloseTo(-1.5);
  });

  it("reads typed prices", () => {
    expect(parsePrice("12.5")).toBe(12.5);
    expect(parsePrice("$3")).toBe(3);
    expect(parsePrice("4,25")).toBe(4.25);
    expect(parsePrice(" ")).toBeNull();
    expect(parsePrice("abc")).toBeUndefined();
    expect(parsePrice("1.234")).toBeUndefined();
  });
});

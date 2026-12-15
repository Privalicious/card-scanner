jest.mock("../db", () => ({ getMeta: jest.fn(), setMeta: jest.fn() }));
import { sellSort } from "../sell";

describe("sell sorter", () => {
  it("splits at the threshold, counting cards with no price as bulk", () => {
    const cards = [{ p: 0.25 }, { p: 1 }, { p: 12.4 }, { p: null }, { p: 0.99 }];
    const r = sellSort(cards, (c) => c.p, 1);
    expect(r.list.map((c) => c.p)).toEqual([1, 12.4]);
    expect(r.bulk).toHaveLength(3);
    expect(r.listTotal).toBeCloseTo(13.4);
    expect(r.bulkTotal).toBeCloseTo(1.24);
  });
});

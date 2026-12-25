import { goalLine, openingText, parseOpening, startOpening, summarize, type Pull } from "../opening";

const pull = (pack: number, price: number | null, name = `card ${price}`): Pull => ({ key: `${pack}-${name}`, pack, name, price });

describe("pack opening", () => {
  it("totals each pack and the whole box", () => {
    const s = summarize(startOpening(20, "a"), [pull(2, 7.5, "Big"), pull(1, 1), pull(1, 0.25)]);
    expect(s.packs.map((p) => [p.pack, p.cards, p.total])).toEqual([[1, 2, 1.25], [2, 1, 7.5]]);
    expect(s.total).toBeCloseTo(8.75);
    expect(s.average).toBeCloseTo(4.375);
    expect(s.best?.name).toBe("Big");
    expect(s.gain).toBeCloseTo(-11.25);
    expect(s.progress).toBeCloseTo(0.4375);
  });

  it("keeps counting cards already saved to the collection", () => {
    const o = { ...startOpening(5, "a"), pack: 2, saved: [pull(1, 4)] };
    const s = summarize(o, [pull(2, 3)]);
    expect(s.total).toBe(7);
    expect(s.progress).toBe(1);
    expect(goalLine(o, s)).toBe("$7.00 of $5.00 · $2.00 ahead");
  });

  it("counts cards without a price as $0 and says how many", () => {
    const s = summarize(startOpening(null, "a"), [pull(1, null), pull(1, 2)]);
    expect([s.cards, s.unpriced, s.total, s.gain]).toEqual([2, 1, 2, null]);
  });

  it("works before anything is scanned and without a cost", () => {
    const o = startOpening(null, "a");
    const s = summarize(o, []);
    expect([s.average, s.progress, s.best]).toEqual([0, 0, null]);
    expect(goalLine(o, s)).toBe("$0.00 so far");
  });

  it("writes a summary to post", () => {
    const o = { ...startOpening(10, "a"), pack: 2 };
    expect(openingText(o, summarize(o, [pull(1, 3, "A"), pull(2, 4, "B")]))).toBe(
      "Opened 2 packs: 2 cards worth $7.00\nPaid $10.00, down $3.00\nBest pull: B ($4.00)\nPack 1: $3.00\nPack 2: $4.00",
    );
  });

  it("survives storage, and ignores damaged data", () => {
    const o = startOpening(12, "a");
    expect(parseOpening(JSON.stringify(o))).toEqual(o);
    expect(parseOpening("{oops")).toBeNull();
    expect(parseOpening("")).toBeNull();
    expect(parseOpening("{}")).toBeNull();
  });
});

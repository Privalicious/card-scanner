import { cardRef, compactLines, reportFile } from "../scanReport";

describe("scan reports", () => {
  it("rounds line positions and keeps corners", () => {
    const [l] = compactLines([{ text: "Khan", x: 10.4, y: 20.6, width: 99.5, height: 30.2, corners: [{ x: 1.2, y: 2.7 }, { x: 3, y: 4 }, { x: 5, y: 6 }, { x: 7, y: 8 }] }]);
    expect(l).toEqual({ text: "Khan", x: 10, y: 21, width: 100, height: 30, corners: [{ x: 1, y: 3 }, { x: 3, y: 4 }, { x: 5, y: 6 }, { x: 7, y: 8 }] });
  });

  it("describes a card briefly", () => {
    const c = { pid: 1, game: "mtg", name: "Sheoldred", norm: "sheoldred", number: "11", numKey: "11", setAbbr: "SDS", setName: "x", rarity: "M", scry: null } as const;
    expect(cardRef(c as any)).toEqual({ pid: 1, game: "mtg", name: "Sheoldred", set: "SDS", number: "11" });
    expect(cardRef(null)).toBeNull();
  });

  it("wraps reports in a file", () => {
    const f = reportFile([{ at: "t", data: { kind: "fixed" } }], "abc");
    expect(f).toMatchObject({ kind: "card-scanner-scan-reports", appVersion: "abc", count: 1, reports: [{ kind: "fixed" }] });
  });
});

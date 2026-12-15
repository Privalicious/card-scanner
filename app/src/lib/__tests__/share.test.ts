import { decodeShare, encodeShare, SHARE_BASE, type ShareCard } from "../share";

const card = (i: number): ShareCard => ({
  pid: 500000 + i, game: i % 2 ? "pokemon" : "mtg", name: `Card number ${i}`, setName: "Foundations", number: `${i}/250`,
  finish: "Normal", condition: "NM", qty: 1 + (i % 3), price: i * 0.37, scry: i % 2 ? null : "0000579f-7b35-4ed3-b44c-db2a538066fe", trade: true, sale: i % 4 === 0,
});

test("a list survives the link round trip", () => {
  const list = { kind: "trade" as const, title: "Trade binder", made: "2026-12-15", cards: [card(1), card(2), card(4)] };
  const url = encodeShare(list);
  expect(url.startsWith(`${SHARE_BASE}#`)).toBe(true);
  expect(url.split("#")[1]).toMatch(/^[A-Za-z0-9_-]+$/);
  const back = decodeShare(url);
  expect(back.cards[1]).toEqual({ ...card(2), price: 0.74 });
  expect(back.cards[2].sale).toBe(true);
});

test("200 cards fit in a link a chat app will take", () => {
  const url = encodeShare({ kind: "want", title: "", made: "2026-12-15", cards: Array.from({ length: 200 }, (_, i) => card(i)) });
  expect(url.length).toBeLessThan(8000);
});

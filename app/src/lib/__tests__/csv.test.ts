jest.mock("../sync", () => ({ GAME_LABELS: { mtg: "Magic", pokemon: "Pokémon", riftbound: "Riftbound" } }));
import { collectionCsv } from "../csv";

test("csv quotes awkward names and includes price", () => {
  const row = {
    id: 1, pid: 5, game: "mtg", finish: "Foil", condition: "NM", qty: 2, for_trade: 1, for_sale: 0, binder: null, added_at: "2026-12-15 01:00:00",
    name: 'Borrowing 100,000 Arrows', norm: "", number: "1", numKey: "1", setAbbr: "PTK", setName: "Portal Three Kingdoms", rarity: "U", scry: "abc",
  } as const;
  const csv = collectionCsv([row as any], new Map([[5, { Foil: [1, 2.5] as [number, number] }]]));
  const line = csv.split("\n")[1];
  expect(line).toBe('Magic,"Borrowing 100,000 Arrows",PTK,Portal Three Kingdoms,1,U,Foil,foil,NM,2,2.50,,yes,,,5,abc,2026-12-15 01:00:00');
});

jest.mock("../db", () => ({ getDb: jest.fn() }));
import { BACKUP_KIND, readBackup } from "../backup";

const good = {
  kind: BACKUP_KIND, version: 1, made: "2026-12-15T12:00:00.000Z", meta: { theme: "brass" },
  tables: {
    collection: [[1, "magic", "Normal", "NM", 3, 0, 1, null, "2026-12-01", 2.5], [2, "pokemon", "Holofoil", "LP", 1, 1, 0, "Trade", "2026-12-02", null]],
    binders: [["Trade", "2026-12-01"]],
    wants: [],
    scan_log: [],
    price_history: [[1, "Normal", "2026-12-14", 3.1, 2.2]],
  },
};

test("reads a good backup and counts copies", () => {
  const { summary } = readBackup(JSON.parse(JSON.stringify(good)));
  expect(summary).toMatch(/^4 cards, 1 binder, 0 wanted/);
});

test("refuses other files and damaged rows", () => {
  expect(() => readBackup({ hello: 1 })).toThrow("isn't a Card Scanner backup");
  const bad = JSON.parse(JSON.stringify(good));
  bad.tables.collection[0].pop();
  expect(() => readBackup(bad)).toThrow("collection looks damaged");
});

jest.mock("../sync", () => ({ DATA_BASE: "https://example.invalid" }));
import { seriesChange } from "../history";

test("change runs from the first to the last known price", () => {
  expect(seriesChange({ days: ["a", "b", "c", "d"], prices: [null, 2, null, 3] })).toBeCloseTo(0.5);
  expect(seriesChange({ days: ["a"], prices: [2] })).toBeNull();
});

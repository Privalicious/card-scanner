jest.mock("../db", () => ({ findCandidates: jest.fn() }));
jest.mock("../jpNames", () => ({ translateLines: (l: unknown) => l }));
import { rawLines } from "../scanner";

test("rebuilds each line's box from its centre and size, not the plugin's x/y", () => {
  // What the Android plugin reports for a box from (100, 400) to (400, 430): x and y are off
  const left = 100, top = 400, width = 300, height = 30;
  const cx = left + width / 2, cy = top + height / 2;
  const text = {
    resultText: "Pikachu",
    blocks: [{
      blockText: "Pikachu",
      blockFrame: { boundingCenterX: cx, boundingCenterY: cy, width, height, x: 0, y: 0 },
      lines: [{
        lineText: "Pikachu",
        lineFrame: { boundingCenterX: cx, boundingCenterY: cy, width, height, x: left / 2 + width / 4, y: 1.5 * top - height / 4 },
        elements: [],
      }],
    }],
  };
  expect(rawLines(text as never)).toEqual([{ text: "Pikachu", x: 100, y: 400, width: 300, height: 30 }]);
});

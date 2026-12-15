import { layouts } from "../ocrLayout";

describe("layouts", () => {
  it("reads an upright frame top to bottom", () => {
    const [down] = layouts([
      { text: "Pikachu", x: 10, y: 0, width: 200, height: 20 },
      { text: "025/165", x: 10, y: 380, width: 80, height: 10 },
    ]);
    expect(down[0].y).toBeLessThan(0.2);
    expect(down[1].y).toBeGreaterThan(0.8);
  });

  it("detects a frame turned sideways and reads along x", () => {
    const options = layouts([
      { text: "Pikachu", x: 400, y: 10, width: 20, height: 200 },
      { text: "Thunder Shock", x: 200, y: 10, width: 15, height: 150 },
      { text: "025/165", x: 0, y: 10, width: 10, height: 80 },
    ]);
    // One of the two directions has the name at the top
    expect(options.some((o) => o[0].y < 0.2 && o[2].y > 0.8)).toBe(true);
  });
});

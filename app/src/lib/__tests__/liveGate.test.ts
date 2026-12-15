import { LiveScanGate } from "../liveGate";

describe("LiveScanGate", () => {
  it("adds a card after two confident reads in a row, once", () => {
    const g = new LiveScanGate(2, 900);
    expect(g.push(1, true, 0)).toBe(false);
    expect(g.push(1, true, 100)).toBe(true);
    expect(g.push(1, true, 200)).toBe(false);
    expect(g.push(1, true, 300)).toBe(false);
  });

  it("can add on the first read when the printing is certain", () => {
    const g = new LiveScanGate(2, 900);
    expect(g.push(5, true, 0, 1)).toBe(true);
    expect(g.push(5, true, 100, 1)).toBe(false);
  });

  it("ignores reads that are not confident", () => {
    const g = new LiveScanGate();
    expect(g.push(1, false, 0)).toBe(false);
    expect(g.push(1, false, 100)).toBe(false);
  });

  it("moves straight on to the next card", () => {
    const g = new LiveScanGate();
    g.push(1, true, 0);
    g.push(1, true, 100);
    expect(g.push(2, true, 200)).toBe(false);
    expect(g.push(2, true, 300)).toBe(true);
  });

  it("allows a duplicate once the card has left the frame", () => {
    const g = new LiveScanGate(2, 900);
    g.push(1, true, 0);
    g.push(1, true, 100);
    expect(g.push(null, false, 500)).toBe(false); // gap too short
    expect(g.push(1, true, 600)).toBe(false);
    expect(g.push(null, false, 1600)).toBe(false); // card gone long enough
    g.push(1, true, 1700);
    expect(g.push(1, true, 1800)).toBe(true);
  });
});

import { LiveScanGate } from "../liveGate";

const gate = () => new LiveScanGate({ needed: 2, clearAfterMs: 1200, cooldownMs: 1500 });

describe("LiveScanGate", () => {
  it("adds a card after two confident reads in a row, once", () => {
    const g = gate();
    expect(g.push(1, true, 0)).toBe(false);
    expect(g.push(1, true, 100)).toBe(true);
    expect(g.push(1, true, 2000)).toBe(false);
    expect(g.push(1, true, 2100)).toBe(false);
  });

  it("can add on the first read when the printing is certain", () => {
    const g = gate();
    expect(g.push(5, true, 0, 1)).toBe(true);
  });

  it("ignores reads that are not confident", () => {
    const g = gate();
    expect(g.push(1, false, 0)).toBe(false);
    expect(g.push(1, false, 100)).toBe(false);
  });

  it("waits out the cooldown before adding the next card", () => {
    const g = gate();
    g.push(1, true, 0);
    g.push(1, true, 100); // added, cooldown until 1600
    expect(g.push(2, true, 300)).toBe(false);
    expect(g.push(2, true, 400)).toBe(false);
    expect(g.push(2, true, 1700)).toBe(false);
    expect(g.push(2, true, 1800)).toBe(true);
  });

  it("holds duplicates by name, even when the printing read changes", () => {
    const g = gate();
    expect(g.push("n:pikachu", true, 0, 1, "pikachu")).toBe(true);
    expect(g.push("p:123", true, 2000, 1, "pikachu")).toBe(false);
    expect(g.push("p:456", true, 2200, 1, "pikachu")).toBe(false);
  });

  it("allows a duplicate once the card has left the frame", () => {
    const g = gate();
    g.push(1, true, 0);
    g.push(1, true, 100);
    expect(g.push(null, false, 600)).toBe(false); // gap too short
    g.push(1, true, 700);
    expect(g.push(null, false, 2000)).toBe(false); // gone 1.3 s
    g.push(1, true, 2100);
    expect(g.push(1, true, 2200)).toBe(true);
  });
});

test("a read must hold steady before it is added (no adds from a half-swapped frame)", () => {
  const g = new LiveScanGate({ needed: 2, steadyMs: 400, cooldownMs: 2500 });
  expect(g.push(1, true, 1000)).toBe(false);
  expect(g.push(1, true, 1200)).toBe(false); // two reads, but only 0.2 s apart
  expect(g.push(1, true, 1450)).toBe(true);
  expect(g.push(2, true, 2000)).toBe(false); // cooldown
  g.setCooldown(500);
  expect(g.push(2, true, 4000)).toBe(false);
  expect(g.push(2, true, 4500)).toBe(true);
});

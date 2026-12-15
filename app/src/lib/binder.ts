import type { RawLine } from "./ocrLayout";

export interface Grid { cols: number; rows: number }
export const GRIDS: (Grid & { label: string })[] = [
  { cols: 3, rows: 3, label: "9-pocket" },
  { cols: 2, rows: 2, label: "4-pocket" },
  { cols: 4, rows: 3, label: "12-pocket" },
];

/** 1-D k-means with evenly spread starting centres; returns each value's cluster, clusters in ascending order. */
function cluster1d(values: number[], k: number): number[] {
  if (!values.length) return [];
  const lo = Math.min(...values), hi = Math.max(...values);
  let centres = Array.from({ length: k }, (_, i) => lo + ((i + 0.5) / k) * (hi - lo));
  let assign: number[] = [];
  for (let iter = 0; iter < 15; iter++) {
    assign = values.map((v) => {
      let best = 0;
      for (let c = 1; c < k; c++) if (Math.abs(v - centres[c]) < Math.abs(v - centres[best])) best = c;
      return best;
    });
    const next = centres.map((c, i) => {
      const xs = values.filter((_, j) => assign[j] === i);
      return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : c;
    });
    if (next.every((c, i) => Math.abs(c - centres[i]) < 0.5)) break;
    centres = next;
  }
  // Keep clusters ordered left-to-right / top-to-bottom
  const order = centres.map((c, i) => [c, i] as const).sort((a, b) => a[0] - b[0]).map(([, i]) => i);
  const rank = new Map(order.map((orig, r) => [orig, r]));
  return assign.map((a) => rank.get(a)!);
}

/**
 * Splits the text read from a photo of a binder page into one group of lines
 * per pocket, in reading order. A photo taken sideways (text boxes taller
 * than wide) has its rows and columns swapped.
 */
export function splitPockets(lines: RawLine[], grid: Grid): RawLine[][] {
  const ok = lines.filter((l) => l.text.trim() && l.width > 0 && l.height > 0);
  const cells: RawLine[][] = Array.from({ length: grid.cols * grid.rows }, () => []);
  if (!ok.length) return cells;
  const sideways = ok.filter((l) => l.height > l.width * 1.2).length > ok.length / 2;
  const cx = ok.map((l) => l.x + l.width / 2);
  const cy = ok.map((l) => l.y + l.height / 2);
  // Sideways: the page's columns run along the photo's y axis
  const across = sideways ? cy : cx;
  const down = sideways ? cx : cy;
  const col = cluster1d(across, grid.cols);
  const row = cluster1d(down, grid.rows);
  ok.forEach((l, i) => cells[row[i] * grid.cols + col[i]].push(l));
  return cells;
}

import type { RawLine } from "./ocrLayout";

export interface Grid { cols: number; rows: number }
export const GRIDS: (Grid & { label: string })[] = [
  { cols: 3, rows: 3, label: "9-pocket" },
  { cols: 4, rows: 3, label: "12-pocket" }, // four across, three down
  { cols: 3, rows: 4, label: "12-pocket tall" }, // three across, four down
  { cols: 2, rows: 2, label: "4-pocket" },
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

/** Where the page guide sat on screen; the photo is shown scaled to cover the view, centred. */
export interface PageGuide { x: number; y: number; width: number; height: number; viewW: number; viewH: number }

/**
 * Turns the lines of a photo upright. Photos are read straight from the file, so their
 * pixels can be turned 90° or 180° from how the phone was held; each line's corner points
 * say which way its text runs, and the most common direction wins. Returns the upright
 * lines and the upright photo size, or null when the lines carry no corner points.
 */
export function uprightLines(lines: RawLine[], imgW: number, imgH: number): { lines: RawLine[]; width: number; height: number } | null {
  const withCorners = lines.filter((l) => l.corners?.length === 4);
  if (!withCorners.length || withCorners.length < lines.length / 2) return null;
  // Votes for the reading direction: 0 = right, 1 = down, 2 = left, 3 = up (screen coordinates)
  const votes = [0, 0, 0, 0];
  for (const l of withCorners) {
    const [a, b] = l.corners!;
    const dx = b.x - a.x, dy = b.y - a.y;
    const dir = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 0 : 2) : (dy >= 0 ? 1 : 3);
    votes[dir] += Math.hypot(dx, dy);
  }
  const dir = votes.indexOf(Math.max(...votes));
  // Upright axes in photo coordinates: u along the text, v down the text
  const r = [[1, 0], [0, 1], [-1, 0], [0, -1]][dir];
  const d = [-r[1], r[0]];
  const map = (x: number, y: number) => [x * r[0] + y * r[1], x * d[0] + y * d[1]];
  const box = [map(0, 0), map(imgW, 0), map(0, imgH), map(imgW, imgH)];
  const u0 = Math.min(...box.map((p) => p[0])), v0 = Math.min(...box.map((p) => p[1]));
  const width = Math.max(...box.map((p) => p[0])) - u0, height = Math.max(...box.map((p) => p[1])) - v0;
  const out = lines.map((l) => {
    const pts = [map(l.x, l.y), map(l.x + l.width, l.y), map(l.x, l.y + l.height), map(l.x + l.width, l.y + l.height)];
    const us = pts.map((p) => p[0] - u0), vs = pts.map((p) => p[1] - v0);
    const x = Math.min(...us), y = Math.min(...vs);
    return { text: l.text, x, y, width: Math.max(...us) - x, height: Math.max(...vs) - y };
  });
  return { lines: out, width, height };
}

/**
 * Splits a binder-page photo into pockets using where the page guide was on screen:
 * each line goes to the pocket its centre falls in, and text outside the page (the next
 * page, the table) is dropped. Falls back to clustering the text when the photo can't be
 * turned upright or most of the text lands outside the guide (the photo was framed
 * differently from the preview).
 */
export function splitPage(lines: RawLine[], grid: Grid, imgW: number, imgH: number, guide: PageGuide | null): RawLine[][] {
  const ok = lines.filter((l) => l.text.trim() && l.width > 0 && l.height > 0);
  // The reported size may already be turned while the pixels are not: trust where the text is
  if (ok.some((l) => l.x + l.width > imgW * 1.02 || l.y + l.height > imgH * 1.02)) [imgW, imgH] = [imgH, imgW];
  const up = guide && imgW > 0 && imgH > 0 ? uprightLines(ok, imgW, imgH) : null;
  if (!up || !guide) return splitPockets(ok, grid);
  const scale = Math.max(guide.viewW / up.width, guide.viewH / up.height);
  const ox = (guide.viewW - up.width * scale) / 2, oy = (guide.viewH - up.height * scale) / 2;
  const cw = guide.width / grid.cols, ch = guide.height / grid.rows;
  const cells: RawLine[][] = Array.from({ length: grid.cols * grid.rows }, () => []);
  let inside = 0;
  for (const l of up.lines) {
    const vx = (l.x + l.width / 2) * scale + ox - guide.x;
    const vy = (l.y + l.height / 2) * scale + oy - guide.y;
    // A little slack round the page edge, for pockets right at the frame
    if (vx < -cw * 0.08 || vy < -ch * 0.06 || vx > guide.width + cw * 0.08 || vy > guide.height + ch * 0.06) continue;
    inside++;
    const c = Math.min(grid.cols - 1, Math.max(0, Math.floor(vx / cw)));
    const r = Math.min(grid.rows - 1, Math.max(0, Math.floor(vy / ch)));
    cells[r * grid.cols + c].push(l);
  }
  if (inside < up.lines.length * 0.5) return splitPockets(up.lines, grid);
  return cells;
}

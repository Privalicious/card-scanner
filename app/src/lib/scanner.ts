import { translateLines } from "./jpNames";
import type { Text } from "react-native-vision-camera-ocr-plus";
import { findCandidates, type CardRecord } from "./db";
import { extractFeatures, isConfident, isNameConfident, lookupKeys, scoreCandidates, type Features, type GameKey, type Scored, type ScoreOptions } from "./match";
import { layouts, type RawLine } from "./ocrLayout";

export interface ScanResult {
  best: Scored<CardRecord>[]; // top candidates, best first
  /** Exact printing is trusted */
  confident: boolean;
  /** Card name is trusted, printing may not be */
  nameConfident: boolean;
  features: Features;
}

export function rawLines(result: Text): RawLine[] {
  return result.blocks
    .flatMap((b) => b.lines)
    .filter((l) => l.lineFrame && l.lineText)
    .map((l) => ({
      // The plugin's frame x/y are not the box's corner (its Android code mixes up the maths),
      // so the box is rebuilt from its centre and size, which are reported straight from ML Kit.
      text: l.lineText,
      x: l.lineFrame.boundingCenterX - l.lineFrame.width / 2,
      y: l.lineFrame.boundingCenterY - l.lineFrame.height / 2,
      width: l.lineFrame.width, height: l.lineFrame.height,
      ...(l.lineCornerPoints && l.lineCornerPoints.length === 4 ? { corners: l.lineCornerPoints } : {}),
    }));
}

const last = new Map<string, { key: string; result: ScanResult | null }>();

/** `area`: names what `keep` keeps ("card", "guide"), so a reading of one is not reused for the other. */
export async function matchText(result: Text, games: GameKey[], opts: ScoreOptions = {}, keep?: (lines: RawLine[]) => RawLine[], area = ""): Promise<ScanResult | null> {
  // The camera often delivers the same reading several frames in a row; reuse the match
  const key = `${games.join(",")}|${opts.pattern ?? ""}|${result.resultText}`;
  const hit = last.get(area);
  if (hit?.key === key) return hit.result;
  // Japanese names become the English names the catalog uses
  const lines = translateLines(rawLines(result));
  const out = await matchLines(keep ? keep(lines) : lines, games, opts);
  last.set(area, { key, result: out });
  return out;
}

/** Identifies one card from its recognized text lines. */
export async function matchLines(lines: RawLine[], games: GameKey[], opts: ScoreOptions = {}): Promise<ScanResult | null> {
  const options = layouts(lines).map(extractFeatures);
  if (!options.length) return null;

  // One database lookup covering every reading direction
  const numKeys = new Set<string>();
  const prefixes = new Set<string>();
  const setCodes = new Set<string>();
  for (const f of options) {
    const k = lookupKeys(f);
    k.numKeys.forEach((x) => numKeys.add(x));
    k.prefixes.forEach((x) => prefixes.add(x));
    k.setCodes.forEach((x) => setCodes.add(x));
  }

  const pick = (candidates: CardRecord[]) => {
    let best: ScanResult | null = null;
    for (const features of options) {
      const scored = scoreCandidates(features, candidates, opts).slice(0, 8);
      if (!scored.length) continue;
      if (!best || scored[0].score > best.best[0].score) {
        best = { best: scored, confident: isConfident(scored), nameConfident: isNameConfident(scored), features };
      }
    }
    return best;
  };

  // Exact names and numbers first; only widen the search when that finds no clear name
  const precise = await findCandidates(games, [...numKeys], [...prefixes], "precise", [...setCodes]);
  const first = pick(precise);
  if (first && (first.confident || first.nameConfident || first.best[0].name >= 0.95)) return first;
  const loose = await findCandidates(games, [], [...prefixes], "loose");
  const seen = new Set(precise.map((c) => c.pid));
  return pick([...precise, ...loose.filter((c) => !seen.has(c.pid))]);
}

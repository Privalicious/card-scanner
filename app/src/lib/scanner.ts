import type { Text } from "react-native-vision-camera-ocr-plus";
import { findCandidates, type CardRecord } from "./db";
import { extractFeatures, isConfident, isNameConfident, lookupKeys, scoreCandidates, type Features, type GameKey, type Scored } from "./match";
import { layouts, type RawLine } from "./ocrLayout";

export interface ScanResult {
  best: Scored<CardRecord>[]; // top candidates, best first
  /** Exact printing is trusted */
  confident: boolean;
  /** Card name is trusted, printing may not be */
  nameConfident: boolean;
  features: Features;
}

function rawLines(result: Text): RawLine[] {
  return result.blocks
    .flatMap((b) => b.lines)
    .filter((l) => l.lineFrame && l.lineText)
    .map((l) => ({ text: l.lineText, x: l.lineFrame.x, y: l.lineFrame.y, width: l.lineFrame.width, height: l.lineFrame.height }));
}

export async function matchText(result: Text, games: GameKey[]): Promise<ScanResult | null> {
  const options = layouts(rawLines(result)).map(extractFeatures);
  if (!options.length) return null;

  // One database lookup covering every reading direction
  const numKeys = new Set<string>();
  const prefixes = new Set<string>();
  for (const f of options) {
    const k = lookupKeys(f);
    k.numKeys.forEach((x) => numKeys.add(x));
    k.prefixes.forEach((x) => prefixes.add(x));
  }
  const candidates = await findCandidates(games, [...numKeys], [...prefixes]);

  let pick: ScanResult | null = null;
  for (const features of options) {
    const best = scoreCandidates(features, candidates).slice(0, 8);
    if (!best.length) continue;
    if (!pick || best[0].score > pick.best[0].score) {
      pick = { best, confident: isConfident(best), nameConfident: isNameConfident(best), features };
    }
  }
  return pick;
}

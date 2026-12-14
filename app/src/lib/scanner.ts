import type { Text } from "react-native-vision-camera-ocr-plus";
import { findCandidates, type CardRecord } from "./db";
import { extractFeatures, isConfident, lookupKeys, scoreCandidates, type GameKey, type OcrLine, type Scored } from "./match";

export interface ScanResult {
  best: Scored<CardRecord>[]; // top candidates, best first
  confident: boolean;
  text: string;
}

/**
 * Turns a camera frame's recognized text into lines positioned within the
 * text area. The frame usually shows more than the card, so positions are
 * relative to the span of recognized text (top line = 0, bottom line = 1).
 */
export function toLines(result: Text): OcrLine[] {
  const lines = result.blocks.flatMap((b) => b.lines).filter((l) => l.lineFrame && l.lineText);
  if (!lines.length) return [];
  const top = Math.min(...lines.map((l) => l.lineFrame.y));
  const bottom = Math.max(...lines.map((l) => l.lineFrame.y + l.lineFrame.height));
  const span = Math.max(1, bottom - top);
  return lines.map((l) => ({
    text: l.lineText,
    y: (l.lineFrame.y + l.lineFrame.height / 2 - top) / span,
    h: l.lineFrame.height / span,
  }));
}

export async function matchText(result: Text, games: GameKey[]): Promise<ScanResult> {
  const features = extractFeatures(toLines(result));
  const { numKeys, prefixes } = lookupKeys(features);
  const candidates = await findCandidates(games, numKeys, prefixes);
  const best = scoreCandidates(features, candidates).slice(0, 8);
  return { best, confident: isConfident(best), text: result.resultText };
}

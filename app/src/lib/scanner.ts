import TextRecognition, { type TextRecognitionResult } from "@react-native-ml-kit/text-recognition";
import { findCandidates, type CardRecord } from "./db";
import { extractFeatures, isConfident, lookupKeys, scoreCandidates, type GameKey, type OcrLine, type Scored } from "./match";

export interface ScanResult {
  best: Scored<CardRecord>[]; // top candidates, best first
  confident: boolean;
  text: string; // raw text, handy for debugging
}

/**
 * Turns ML Kit's result into lines positioned within the text area. The photo
 * usually shows more than the card, so positions are relative to the span of
 * recognized text (top line = 0, bottom line = 1), not the whole photo.
 */
export function toLines(result: TextRecognitionResult): OcrLine[] {
  const lines = result.blocks.flatMap((b) => b.lines).filter((l) => l.frame);
  if (!lines.length) return [];
  const top = Math.min(...lines.map((l) => l.frame!.top));
  const bottom = Math.max(...lines.map((l) => l.frame!.top + l.frame!.height));
  const span = Math.max(1, bottom - top);
  return lines.map((l) => ({
    text: l.text,
    y: (l.frame!.top + l.frame!.height / 2 - top) / span,
    h: l.frame!.height / span,
  }));
}

export async function scanPhoto(uri: string, games: GameKey[]): Promise<ScanResult> {
  const result = await TextRecognition.recognize(uri);
  const lines = toLines(result);
  const features = extractFeatures(lines);
  const { numKeys, prefixes } = lookupKeys(features);
  const candidates = await findCandidates(games, numKeys, prefixes);
  const scored = scoreCandidates(features, candidates).slice(0, 8);
  return { best: scored, confident: isConfident(scored), text: result.text };
}

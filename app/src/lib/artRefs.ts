import jpeg from "jpeg-js";
import { IMAGE_HEADERS, tcgImageUrl } from "./cards";
import { familyCards, savePrint, type CardRecord } from "./db";
import { fingerprint, normalizeFp, type PrintRef } from "./print";

/**
 * Art references for telling apart printings that share a name (regular vs illustration rare, reprints),
 * for any game. Each printing's picture is fetched from TCGplayer once (the same pictures the daily
 * rune fingerprints use), reduced to the colour grid, and kept on the phone.
 */
const failed = new Set<number>();

async function fingerprintOf(pid: number): Promise<number[] | null> {
  if (failed.has(pid)) return null;
  try {
    const res = await fetch(tcgImageUrl(pid, "small"), { headers: IMAGE_HEADERS });
    if (!res.ok) throw new Error(String(res.status));
    const img = jpeg.decode(new Uint8Array(await res.arrayBuffer()), { useTArray: true, formatAsRGBA: true });
    const fp = fingerprint(img.data, img.width, img.height).map((x) => Math.round(x));
    await savePrint(pid, fp);
    return fp;
  } catch {
    failed.add(pid);
    return null;
  }
}

/** References for every printing of this card's exact name; empty when there's only one printing. */
export async function familyRefs(top: CardRecord): Promise<PrintRef<CardRecord>[]> {
  const rows = await familyCards(top.game, top.norm);
  if (rows.length < 2) return [];
  const out: PrintRef<CardRecord>[] = [];
  for (let i = 0; i < rows.length; i += 4) {
    const batch = await Promise.all(rows.slice(i, i + 4).map(async (r) => {
      const fp = r.fp ? (JSON.parse(r.fp) as number[]) : await fingerprintOf(r.pid);
      return fp ? { item: r as CardRecord, fp: normalizeFp(fp) } : null;
    }));
    for (const b of batch) if (b) out.push(b);
  }
  return out.length >= 2 ? out : [];
}

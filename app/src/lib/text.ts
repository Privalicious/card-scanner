/** Lowercase, strip accents and punctuation, collapse spaces. */
export function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[’'`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Collector number key: "006/017" -> "6", "0249" -> "249", "SV001" -> "sv1". */
export function numberKey(raw: string): string {
  const head = raw.split("/")[0].trim().toLowerCase();
  const m = head.match(/^([a-z]*)0*(\d+)(.*)$/);
  if (!m) return head;
  return `${m[1]}${m[2]}${m[3]}`;
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** 1 = identical, 0 = nothing in common. */
export function similarity(a: string, b: string): number {
  const len = Math.max(a.length, b.length);
  return len ? 1 - levenshtein(a, b) / len : 1;
}

/**
 * How well a name read off the card matches a catalog name. Catalog names
 * often carry a variant suffix ("Smaug the Magnificent Borderless",
 * "Mewtwo Star"), so the read name is compared with the catalog name cut to
 * the same number of words, with a small penalty for each extra word.
 */
export function nameScore(read: string, catalogNorm: string): number {
  const r = read.split(" ");
  const c = catalogNorm.split(" ");
  const head = c.slice(0, r.length).join(" ");
  const extra = Math.max(0, c.length - r.length);
  return Math.max(0, similarity(read, head) - extra * 0.02);
}

/**
 * TCGplayer puts the collector number into many names ("Shuckle 011 132",
 * "Melmetal GX SM178"); the card itself does not print it there. Returns the
 * normalized name with those number tokens removed.
 */
export function catalogNorm(name: string, number: string): string {
  const parts = new Set(
    number
      .split("/")
      .map((p) => p.trim().toLowerCase())
      .filter(Boolean)
      .flatMap((p) => [p, numberKey(p)]),
  );
  const toks = normalize(name)
    .split(" ")
    .filter((t) => !parts.has(t) && !parts.has(numberKey(t)));
  return toks.join(" ");
}

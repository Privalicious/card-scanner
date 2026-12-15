import { deflateRaw, inflateRaw } from "pako";
import type { GameKey } from "./match";

/** The viewer page; the list travels in the link's #fragment, so it never reaches a server. */
export const SHARE_BASE = "https://privalicious.github.io/card-scanner/";
export const SHARE_GAMES: GameKey[] = ["mtg", "pokemon", "riftbound", "pokemonjp"];
/** Links past this many cards get long enough that some chat apps cut them. */
export const SHARE_MAX = 400;

export interface ShareCard {
  pid: number; game: GameKey; name: string; setName: string; number: string;
  finish: string; condition: string; qty: number; price: number | null; scry: string | null;
  trade?: boolean; sale?: boolean;
}
export interface ShareList { kind: "trade" | "want"; title: string; made: string; cards: ShareCard[] }

// Each card as a short array: [pid, game, name, set, number, finish, condition, qty, price, image, flags]
type Packed = [number, number, string, string, string, string, string, number, number | null, string | null, number];

function b64url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function unb64url(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export function encodeShare(list: ShareList): string {
  const c: Packed[] = list.cards.slice(0, SHARE_MAX).map((x) => [
    x.pid, SHARE_GAMES.indexOf(x.game), x.name, x.setName, x.number, x.finish, x.condition, x.qty,
    x.price == null ? null : Math.round(x.price * 100) / 100, x.scry, (x.trade ? 1 : 0) | (x.sale ? 2 : 0),
  ]);
  const json = JSON.stringify({ v: 1, k: list.kind, t: list.title, d: list.made, c });
  return `${SHARE_BASE}#${b64url(deflateRaw(json))}`;
}

/** The viewer page does the same in the browser; this is for tests. */
export function decodeShare(url: string): ShareList {
  const raw = JSON.parse(inflateRaw(unb64url(url.split("#")[1]), { toText: true }) as string);
  return {
    kind: raw.k, title: raw.t, made: raw.d,
    cards: (raw.c as Packed[]).map(([pid, g, name, setName, number, finish, condition, qty, price, scry, f]) => ({
      pid, game: SHARE_GAMES[g], name, setName, number, finish, condition, qty, price, scry, trade: !!(f & 1), sale: !!(f & 2),
    })),
  };
}

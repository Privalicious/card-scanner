import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import * as Haptics from "expo-haptics";
import { CardImage } from "../components/CardImage";
import { Link, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type ComponentRef } from "react";
import { Animated, AppState, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Camera, CommonResolutions, type CameraRef, useCameraDevice, useCameraPermission, useFrameOutput, usePhotoOutput } from "react-native-vision-camera";
import { PhotoRecognizer, useTextRecognition, type Text as OcrText } from "react-native-vision-camera-ocr-plus";
import { createSynchronizable, scheduleOnRN } from "react-native-worklets";
import { BinderPicker } from "../components/BinderPicker";
import { BinderReview, type Pocket } from "../components/BinderReview";
import { CardFixer, type PendingScan } from "../components/CardFixer";
import { OpeningBar, OpeningSheet } from "../components/OpeningSheet";
import { ScanHistory } from "../components/ScanHistory";
import { GRIDS, splitPage, type PageGuide } from "../lib/binder";
import { familyRefs } from "../lib/artRefs";
import { CONDITIONS, money, pickFinish, priceOf, type Condition } from "../lib/cards";
import { askFeedback, bigPullFeedback, feedbackPrefs, loadScanPause, loadFeedback, scanFeedback } from "../lib/feedback";
import { addScanReport, addToCollection, getMeta, listBinders, setMeta, getPrices, logScans, printsInFamily, recordOwnedPrices, removeFromCollection, type CardRecord, type PriceData } from "../lib/db";
import { LiveScanGate } from "../lib/liveGate";
import { cardRef, compactLines, type ScanContext, type ScanReport } from "../lib/scanReport";
import { readChecks, type Features, type GameKey } from "../lib/match";
import { artMargin, cameraFingerprints, MIN_MARGIN, needsPrint, normalizeFp, pickPrint, sampleThumbs, frameLuma, lowLightNext, type GuideRect, type Orientation, type PrintRef } from "../lib/print";
import { matchLines, matchText, rawLines } from "../lib/scanner";
import { guideMask, insideGuide, type ViewBox } from "../lib/ocrLayout";
import { parseOpening, startOpening, summarize, type Opening, type Pull } from "../lib/opening";
import { boxRect, CardTracker, findCard, sampleArea, toView, type CardBox } from "../lib/cardTrack";
import { loadJpNames } from "../lib/jpNames";
import { loadSellThreshold, sellSort } from "../lib/sell";
import { enabledGames, GAME_LABELS, lastSync, sync } from "../lib/sync";
import { TrackBox, type TrackBoxHandle } from "../components/TrackBox";
import { GradButton, frameBorder } from "../components/Themed";
import { C, display, L, label, themed } from "../lib/theme";

const sides = (c: string) => ({ borderTopColor: c, borderRightColor: c, borderBottomColor: c, borderLeftColor: c });

/** How long a card must read the same uncertain way before scanning stops to ask. */
const ASK_AFTER_MS = 900;
/** How long a rune waits for an art check before falling back to the name alone. */
const ART_WAIT_MS = 1500;
/** Pokémon ball-pattern printings look the same to the camera's text reader; the person picks which they're scanning. */
const PATTERNS = [
  { key: "", label: "No ball pattern" },
  { key: "poke ball", label: "Poké Ball pattern" },
  { key: "master ball", label: "Master Ball pattern" },
  { key: "energy", label: "Energy symbol pattern" },
];
/** Text is kept a little beyond the tracked outline, which can sit just inside a dark card's edge. */
const CARD_SLACK = 1.18;
const BIG_PULL = 20; // dollars
const ART_WAIT_READ_MS = 700; // number read too: a short look at the art, then trust the number

interface Review {
  options: CardRecord[];
  features: Features;
}

/**
 * Live scanner: the camera reads text continuously. A card it is sure of
 * goes straight into the list. When it can read a card but isn't sure which
 * one it is, scanning stops and waits for you to pick the card or tap Rescan.
 */
export default function Scan() {
  const { hasPermission, requestPermission } = useCameraPermission();
  const device = useCameraDevice("back");
  const [focused, setFocused] = useState(true);
  const [appActive, setAppActive] = useState(true);
  const [paused, setPaused] = useState(false);
  const [games, setGames] = useState<GameKey[]>([]);
  const [active, setActive] = useState<GameKey[]>([]);
  const [hasData, setHasData] = useState<boolean | null>(null);
  const [foil, setFoil] = useState(false);
  const [pattern, setPattern] = useState("");
  const [condition, setCondition] = useState<Condition>("NM");
  const [torch, setTorch] = useState(false);
  const [status, setStatus] = useState<{ text: string; read?: string; tone?: "good" | "warn" } | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [pending, setPending] = useState<PendingScan[]>([]);
  // Sell sorter: show everything, only cards worth listing, or only bulk
  const [sellView, setSellView] = useState<"all" | "list" | "bulk">("all");
  const [sellAt, setSellAt] = useState(1);
  const [jpReady, setJpReady] = useState(false);
  const [fixing, setFixing] = useState<PendingScan | null>(null);
  const [showRaw, setShowRaw] = useState(false);
  const [raw, setRaw] = useState("");
  const [binder, setBinder] = useState(false);
  const [gridIdx, setGridIdx] = useState(0);
  const [debug, setDebug] = useState<{ boxes: ViewBox[]; info: string } | null>(null);
  const debugOn = useRef(false);
  debugOn.current = !!debug;
  const [binderBusy, setBinderBusy] = useState(false);
  const [pockets, setPockets] = useState<Pocket[] | null>(null);
  const [pocketPrices, setPocketPrices] = useState<Map<number, PriceData>>(new Map());
  const [history, setHistory] = useState(false);
  const [undo, setUndo] = useState<{ label: string; run: () => void } | null>(null);
  const [saveBinder, setSaveBinder] = useState<string | null>(null);
  const [pickBinder, setPickBinder] = useState(false);
  // Opening packs: scans count toward the current pack, against what the packs cost
  const [opening, setOpening] = useState<Opening | null>(null);
  const [openingSheet, setOpeningSheet] = useState(false);
  const openingRef = useRef<Opening | null>(null);
  /** Changes the opening and keeps it on the phone, so closing the app mid-box doesn't lose the saved packs. */
  const updateOpening = useCallback((change: (o: Opening | null) => Opening | null) => {
    openingRef.current = change(openingRef.current);
    setOpening(openingRef.current);
    setMeta("opening", openingRef.current ? JSON.stringify(openingRef.current) : "").catch(() => {});
  }, []);
  useEffect(() => {
    getMeta("opening").then((v) => {
      if (!openingRef.current) setOpening(openingRef.current = parseOpening(v));
    }).catch(() => {});
  }, []);
  const [flash, setFlash] = useState<{ card: CardRecord; price: number | null; sure: boolean; key: number; big: boolean; checks: ReturnType<typeof readChecks> | null } | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showRawRef = useRef(false);
  showRawRef.current = showRaw;

  // Two matching reads at least 0.4 s apart: a frame caught mid-swap, with two cards in it, can't hold that long
  const gate = useRef(new LiveScanGate({ steadyMs: 400, cooldownMs: 2500 }));
  const busy = useRef(false);
  const halted = useRef(false); // true while waiting for the user
  const unsure = useRef<{ key: string; since: number } | null>(null);
  // Art check for cards whose printings share their text (Riftbound runes):
  // the frame worklet grabs a thumbnail of the guide when `printReq` holds the guide's position
  const printReq = useMemo(() => createSynchronizable<string>(""), []);
  const guideRect = useRef<GuideRect | null>(null);
  const rootRef = useRef<ComponentRef<typeof View>>(null);
  const cameraRef = useRef<CameraRef>(null);
  // What the scanner read for the card it's adding now (see lib/scanReport.ts)
  const scanCtx = useRef<ScanContext | null>(null);
  const pageCtx = useRef<{ ctx: ScanContext; first: (CardRecord | null)[] } | null>(null);
  const report = (r: Omit<ScanReport, "v" | "at">) => {
    addScanReport({ v: 1, at: new Date().toISOString(), ...r }).catch(() => {});
  };
  // Tap to focus: where the last tap landed (shows a ring there for a moment)
  const [focusRing, setFocusRing] = useState<{ x: number; y: number; key: number } | null>(null);
  const tapStart = useRef<{ x: number; y: number; t: number } | null>(null);
  const focusAt = useCallback((x: number, y: number) => {
    setFocusRing({ x, y, key: Date.now() });
    cameraRef.current?.focusTo({ x, y }, { responsiveness: "snappy", adaptiveness: "continuous" }).catch(() => {});
  }, []);
  // Low light: the frame worklet reports the middle of the frame's brightness every few frames
  const [lowLight, setLowLight] = useState(false);
  const lumas = useRef<number[]>([]);
  const lumaTick = useMemo(() => createSynchronizable<number>(0), []);
  const onLuma = useCallback((v: number) => {
    const r = lumas.current;
    r.push(v);
    if (r.length > 4) r.shift();
    setLowLight((was) => lowLightNext(was, r));
  }, []);
  const guideRef = useRef<ComponentRef<typeof View>>(null);
  // Card tracking: the frame worklet looks for the card's outline around `trackGuide` (the guide, or "" when off)
  const trackGuide = useMemo(() => createSynchronizable<string>(""), []);
  const trackAngle = useMemo(() => createSynchronizable<number | null>(null), []);
  const trackNext = useMemo(() => createSynchronizable<number>(0), []);
  const tracker = useRef(new CardTracker());
  const trackBox = useRef<TrackBoxHandle>(null);
  const [tracking, setTracking] = useState(false);
  const onTrack = useCallback((found: CardBox | null) => {
    const guide = guideRect.current;
    if (!guide) return;
    const box = halted.current ? (tracker.current.reset(), null) : tracker.current.push(found);
    trackBox.current?.show(box, guide);
    setTracking(!!box);
  }, []);
  const thumbs = useRef<{ data: number[]; at: number } | null>(null);
  const artWait = useRef<{ norm: string; since: number } | null>(null);
  const lastArt = useRef<number | null>(null);
  const printRefs = useRef(new Map<string, PrintRef<CardRecord>[]>());
  const settings = useRef({ foil, condition, active, pattern });
  settings.current = { foil, condition, active, pattern };
  halted.current = paused || !!review || !!fixing || binder || history || openingSheet;

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      const sub = AppState.addEventListener("change", (s) => setAppActive(s === "active"));
      (async () => {
        loadFeedback().catch(() => {});
        loadSellThreshold().then(setSellAt).catch(() => {});
        loadScanPause().then((sec) => gate.current.setCooldown(sec * 1000)).catch(() => {});
        loadJpNames().then(setJpReady).catch(() => {});
        // The binder scans are saved to, if it still exists
        const gl = await getMeta("binderGrid");
        const gi = GRIDS.findIndex((x) => x.label === gl);
        if (gi >= 0) setGridIdx(gi);
        const sb = await getMeta("scanBinder");
        setSaveBinder(sb && (await listBinders()).some((b) => b.name === sb) ? sb : null);
        const g = await enabledGames();
        setGames(g);
        // One game at a time: the last one you picked, else Magic (or the first game you have)
        const last = (await getMeta("scanGame")) as GameKey | null;
        setActive((a) => {
          const kept = a.filter((x) => g.includes(x)).slice(0, 1);
          return kept.length ? kept : last && g.includes(last) ? [last] : g.includes("mtg") ? ["mtg"] : g.slice(0, 1);
        });
        const ok = (await Promise.all(g.map((x) => getMeta(`catalog:${x}`)))).some(Boolean);
        setHasData(ok);
        const { checkedAt } = await lastSync();
        if (ok && (!checkedAt || Date.now() - new Date(checkedAt).getTime() > 20 * 3600e3)) {
          sync().catch(() => {}); // quiet daily price refresh; the Settings tab shows errors
        }
      })();
      return () => {
        setFocused(false);
        sub.remove();
      };
    }, []),
  );

  const toPending = useCallback(async (card: CardRecord, alternatives: CardRecord[], confident: boolean): Promise<PendingScan> => {
    const prices = (await getPrices([card.pid])).get(card.pid);
    return {
      key: `${Date.now()}-${card.pid}-${Math.random()}`,
      card,
      alternatives,
      confident,
      finish: pickFinish(prices, settings.current.foil),
      condition: settings.current.condition,
      prices,
    };
  }, []);

  /** Which pack a card scanned now belongs to, if packs are being opened. */
  const packTag = () => (openingRef.current ? { id: openingRef.current.id, pack: openingRef.current.pack } : undefined);

  const add = useCallback(async (card: CardRecord, alternatives: CardRecord[], confident: boolean, features?: Features) => {
    const opened = packTag();
    const p = { ...(await toPending(card, alternatives, confident)), ctx: scanCtx.current, opened };
    setPending((xs) => [p, ...xs]);
    logScans([{ pid: card.pid, game: card.game, finish: p.finish, condition: p.condition }]).catch(() => {});
    scanFeedback(confident ? "sure" : "check");
    setStatus({ text: `Added ${card.name}`, tone: confident ? "good" : "warn" });
    const price = priceOf(p.prices, p.finish);
    // A big pull ($20 or more) always gets the moment, with what was read to back it up
    const big = (price ?? 0) >= BIG_PULL;
    if (big) bigPullFeedback();
    if (feedbackPrefs().flash || big) {
      // Show the card big for a moment, so you can tell it's right without looking down
      if (flashTimer.current) clearTimeout(flashTimer.current);
      const checks = features ? readChecks(features, card) : null;
      setFlash({ card, price, sure: confident, key: Date.now(), big, checks });
      flashTimer.current = setTimeout(() => setFlash(null), big ? 2600 : 1400);
    }
  }, [toPending]);

  const measureGuide = useCallback(() => {
    const root = rootRef.current, guide = guideRef.current;
    if (!root || !guide) return;
    root.measureInWindow((rx, ry, viewW, viewH) => {
      guide.measureInWindow((gx, gy, width, height) => {
        if (width > 0 && viewW > 0) {
          guideRect.current = { x: gx - rx, y: gy - ry, width, height, viewW, viewH };
          trackGuide.setBlocking(JSON.stringify(guideRect.current));
        }
      });
    });
  }, [trackGuide]);

  // Where the binder-page guide sits, to tell which pocket each line of the photo is in
  const pageRef = useRef<ComponentRef<typeof View>>(null);
  const pageRect = useRef<PageGuide | null>(null);
  const measurePage = useCallback(() => {
    const root = rootRef.current, page = pageRef.current;
    if (!root || !page) return;
    root.measureInWindow((rx, ry, viewW, viewH) => {
      page.measureInWindow((gx, gy, width, height) => {
        if (width > 0 && viewW > 0) pageRect.current = { x: gx - rx, y: gy - ry, width, height, viewW, viewH };
      });
    });
  }, []);

  const onThumbs = useCallback((data: number[]) => {
    thumbs.current = { data, at: Date.now() };
  }, []);

  /** Art references: runes from the daily data; other cards from their printings' pictures (fetched once). */
  const loadRefs = useCallback(async (top: CardRecord, family: boolean) => {
    const key = `${family ? "f" : "r"}:${top.game}:${top.norm}`;
    let refs = printRefs.current.get(key);
    if (!refs) {
      if (family) refs = await familyRefs(top);
      else {
        const rows = await printsInFamily(top.game, top.norm);
        refs = rows.map((r) => ({ item: r, fp: normalizeFp(JSON.parse(r.fp) as number[]) }));
      }
      printRefs.current.set(key, refs);
    }
    return refs;
  }, []);

  /** Closest print by art among the printings in this card's family, if a fresh thumbnail is in. */
  const checkArt = useCallback(async (top: CardRecord, family = false) => {
    // Ask for the next frame's thumbnails: the guide, and the card itself when its outline is known
    const guide = guideRect.current, box = tracker.current.box;
    if (guide) printReq.setBlocking(JSON.stringify({ guide, card: box && boxRect(box, guide), angle: box?.angle ?? 0 }));
    const t = thumbs.current;
    if (!t || Date.now() - t.at > 800) return null;
    const refs = await loadRefs(top, family);
    if (!refs.length) return null;
    return pickPrint(cameraFingerprints(t.data), refs);
  }, [printReq, loadRefs]);

  // Runs on the JS thread for recognized frames; frames that arrive while busy or halted are dropped.
  const onText = useCallback(async (text: OcrText, frameW = 0, frameH = 0, orientation = "") => {
    if (busy.current || halted.current) return;
    if (gate.current.isQuiet()) {
      // Cooldown after an add: only note whether a card is still in view
      gate.current.push(text.blocks.length ? "in-view" : null, false);
      return;
    }
    busy.current = true;
    const box = tracker.current.box;
    const card = box && guideRect.current ? boxRect(box, guideRect.current) : null;
    if (showRawRef.current) {
      setRaw(text.resultText.slice(0, 400));
      // Draw where each line was placed on screen, to check the frame filter on a real phone
      const g = guideRect.current;
      if (g && frameW && frameH) {
        const m = guideMask(rawLines(text), frameW, frameH, orientation, card ?? g, card ? CARD_SLACK : undefined);
        setDebug({ boxes: m.boxes, info: `${frameW}×${frameH} ${orientation} · ${m.mode} · ${card ? "card" : "guide"} · view ${Math.round(g.viewW)}×${Math.round(g.viewH)}` });
      }
    } else if (debugOn.current) setDebug(null);
    try {
      const read = (from: "card" | "guide", area: GuideRect | null, slack?: number) =>
        matchText(text, settings.current.active, { pattern: settings.current.pattern || undefined }, (lines) => insideGuide(lines, frameW, frameH, orientation, area, slack), from);
      let result: Awaited<ReturnType<typeof read>> = null;
      if (text.blocks.length) {
        // The card's own text first; if that isn't clear (the outline may be on the wrong edge), all text in the guide
        if (card) result = await read("card", card, CARD_SLACK);
        if (!result?.confident && !result?.nameConfident) result = (await read("guide", guideRect.current)) ?? result;
      }
      if (halted.current) return;
      if (!result) {
        gate.current.push(null, false);
        unsure.current = null;
        setStatus(null);
        return;
      }
      const { best, confident, nameConfident, features } = result;
      const top = best[0].card;
      scanCtx.current = {
        mode: "live", frameW, frameH, orientation, guide: guideRect.current ? { ...guideRect.current } : null,
        ...(card ? { card } : {}),
        games: [...settings.current.active], pattern: settings.current.pattern || undefined, lines: compactLines(rawLines(text)),
      };
      const readLine = describeRead(features);

      // Runes share their text across printings: the art decides, whether or not the number was read.
      // Any other card whose name was read but not its number, and that has several printings
      // (regular and illustration rare, reprints), is told apart by its art too.
      const rune = needsPrint(top.game, top.name);
      const family = !rune && nameConfident && !confident && (await loadRefs(top, true)).length > 1;
      if ((confident || nameConfident) && (rune || family)) {
        unsure.current = null;
        const pick = await checkArt(top, family);
        if (halted.current) return;
        // A narrower lead counts when the same print comes out on top twice in a row
        // (dark or busy art, such as the purple runes, rarely clears the full margin in one frame)
        const steady = !!pick?.best && pick.best.pid === lastArt.current && artMargin(pick) >= MIN_MARGIN / 2;
        lastArt.current = pick?.best?.pid ?? null;
        if (pick?.best && (pick.confident || steady)) {
          artWait.current = null;
          // Same art reprinted in several sets: take the newest, and only call it exact if there's one
          const card = [...pick.sameArt].sort((a, b) => (b.released ?? "").localeCompare(a.released ?? ""))[0];
          const exact = pick.sameArt.length === 1;
          setStatus({ text: `${card.name} · ${card.setAbbr}${exact ? "" : " (checking printing…)"}`, read: `${readLine} · art match` });
          if (gate.current.push(`a:${card.pid}`, true, Date.now(), 2, top.norm)) {
            await add(card, pick.ranked.map((m) => m.item), exact, features);
          }
          return;
        }
        const now = Date.now();
        if (!artWait.current || artWait.current.norm !== top.norm) artWait.current = { norm: top.norm, since: now };
        // When the number was read too, give the art only a moment, then trust the number
        if (now - artWait.current.since < (confident ? ART_WAIT_READ_MS : ART_WAIT_MS)) {
          setStatus({ text: `${top.name} (checking art…)`, read: readLine });
          gate.current.push(`w:${top.norm}`, false);
          return;
        }
        // Art unclear: add the closest-looking print, marked to check
        if (pick?.best && !confident) {
          const card = pick.best;
          setStatus({ text: `${card.name} (checking printing…)`, read: readLine });
          if (gate.current.push(`n:${top.norm}`, true, now, 2, top.norm)) {
            artWait.current = null;
            await add(card, pick.ranked.map((m) => m.item), false, features);
          }
          return;
        }
        artWait.current = null;
      }

      if (confident || nameConfident) {
        unsure.current = null;
        const key = confident ? `p:${top.pid}` : `n:${top.norm}`;
        setStatus({ text: `${top.name}${confident ? "" : " (checking printing…)"}`, read: readLine });
        // Name and number both matched: one read is enough. Name only: wait for a second read.
        if (gate.current.push(key, true, Date.now(), 2, top.norm)) {
          // Name-only matches are added as the newest printing, marked to check
          await add(top, best.map((b) => b.card), confident, features);
        }
        return;
      }

      // Readable but not sure: wait briefly for a better frame, then stop and ask
      gate.current.push(`u:${top.pid}`, false);
      const key = top.norm;
      const now = Date.now();
      if (!unsure.current || unsure.current.key !== key) unsure.current = { key, since: now };
      setStatus({ text: `Reading… maybe ${top.name}`, read: readLine, tone: "warn" });
      if (now - unsure.current.since >= ASK_AFTER_MS) {
        unsure.current = null;
        askFeedback();
        setReview({ options: dedupe(best.map((b) => b.card)).slice(0, 6), features });
      }
    } catch {
      // A bad frame is not worth interrupting the scan for
    } finally {
      busy.current = false;
    }
  }, [add, checkArt]);

  // With Pokémon JP on, the Japanese reader runs (it reads Latin letters and numbers too, a little slower);
  // otherwise the faster Latin-only one. The options must keep their identity, or a new reader is made every render.
  const readJapanese = active.includes("pokemonjp") && jpReady;
  const ocrOptions = useMemo(
    () => (readJapanese
      ? { language: "japanese" as const, frameSkipThreshold: 2 }
      : { language: "latin" as const, frameSkipThreshold: 2, useLightweightMode: true }),
    [readJapanese],
  );
  const { scanText } = useTextRecognition(ocrOptions);
  const frameOutput = useFrameOutput({
    pixelFormat: "rgb", // required by the OCR plugin on Android
    // Full-HD frames: small text (collector numbers, set codes, dark card frames) reads far better than at preview size
    targetResolution: CommonResolutions.FHD_16_9,
    enablePreviewSizedOutputBuffers: false,
    dropFramesWhileBusy: true,
    onFrame: (frame) => {
      "worklet";
      const result = scanText(frame);
      scheduleOnRN(onText, result, frame.width, frame.height, frame.orientation as string);
      const tick = lumaTick.getDirty() + 1;
      lumaTick.setBlocking(tick % 12);
      if (tick >= 12 && frame.hasPixelBuffer) {
        try {
          scheduleOnRN(onLuma, frameLuma(new Uint8Array(frame.getPixelBuffer()), frame.width, frame.height, frame.bytesPerRow));
        } catch {
          // No pixels this frame
        }
      }
      // Where is the card? Rests three times as long as each look took, so text reading keeps most of the thread
      const area = trackGuide.getDirty();
      const started = Date.now();
      if (area !== "" && started >= trackNext.getDirty() && frame.hasPixelBuffer) {
        let found: CardBox | null = null;
        try {
          const guide = JSON.parse(area) as GuideRect;
          const px = new Uint8Array(frame.getPixelBuffer());
          const card = findCard(sampleArea(px, frame.width, frame.height, frame.bytesPerRow, frame.orientation as Orientation, frame.isMirrored, guide), trackAngle.getDirty());
          trackAngle.setBlocking(card ? card.angle : null);
          found = card ? toView(card, guide) : null;
        } catch {
          // No pixels this frame
        }
        const ended = Date.now();
        trackNext.setBlocking(ended + Math.max(60, (ended - started) * 3));
        scheduleOnRN(onTrack, found);
      }
      const req = printReq.getDirty();
      if (req !== "" && frame.hasPixelBuffer) {
        printReq.setBlocking("");
        try {
          const { guide, card, angle } = JSON.parse(req) as { guide: GuideRect; card: GuideRect | null; angle: number };
          const px = new Uint8Array(frame.getPixelBuffer());
          const o = frame.orientation as Orientation;
          let thumb = sampleThumbs(px, frame.width, frame.height, frame.bytesPerRow, o, frame.isMirrored, guide);
          if (card) thumb = thumb.concat(sampleThumbs(px, frame.width, frame.height, frame.bytesPerRow, o, frame.isMirrored, card, angle));
          scheduleOnRN(onThumbs, thumb);
        } catch {
          // No pixels this frame; the next request will try again
        }
      }
      frame.dispose();
    },
  });

  const rescan = () => {
    setReview(null);
    setStatus(null);
    unsure.current = null;
  };

  const pickFromReview = async (card: CardRecord) => {
    if (!review) return;
    const { options, features } = review;
    setReview(null);
    report({ kind: "picked", guessed: cardRef(options[0]), correct: cardRef(card), options: options.slice(0, 6).map(cardRef).filter((c) => !!c), ctx: scanCtx.current });
    await add(card, options, true, features);
    // Cooldown and duplicate hold apply to hand-picked cards too
    gate.current.markAdded(card.norm);
  };

  /** Shows an Undo button for a few seconds. */
  const offerUndo = (label: string, run: () => void) => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndo({ label, run });
    undoTimer.current = setTimeout(() => setUndo(null), 7000);
  };

  const saveAll = async () => {
    const saved = pending;
    const items = saved.map((p) => ({ pid: p.card.pid, game: p.card.game, finish: p.finish, condition: p.condition, qty: 1, binder: saveBinder }));
    await addToCollection(items);
    recordOwnedPrices().catch(() => {});
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const where = saveBinder ?? "your collection";
    setStatus({ text: `Saved ${saved.length} card${saved.length === 1 ? "" : "s"} to ${where}`, tone: "good" });
    setPending([]);
    // Saved cards leave the list but still count toward the opening
    const o = openingRef.current;
    const pulls = o ? pullsOf(saved, o) : [];
    if (o && pulls.length) updateOpening((x) => x && { ...x, saved: [...x.saved, ...pulls] });
    gate.current.reset();
    offerUndo(`Saved ${saved.length} to ${where}`, async () => {
      await removeFromCollection(items);
      setPending((xs) => [...xs, ...saved]);
      const keys = new Set(pulls.map((p) => p.key));
      if (o && keys.size) updateOpening((x) => (x?.id === o.id ? { ...x, saved: x.saved.filter((p) => !keys.has(p.key)) } : x));
      setStatus({ text: "Save undone", tone: "warn" });
    });
  };

  const clearAll = () => {
    const cleared = pending;
    setPending([]);
    gate.current.reset();
    offerUndo(`Cleared ${cleared.length} card${cleared.length === 1 ? "" : "s"}`, () => setPending((xs) => [...cleared, ...xs]));
  };

  // ---- opening packs ----
  const openingSum = opening ? summarize(opening, pullsOf(pending, opening)) : null;

  const nextPack = () => {
    const done = openingSum?.packs.find((p) => p.pack === opening?.pack);
    if (!done) return;
    updateOpening((o) => o && { ...o, pack: o.pack + 1 });
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setStatus({ text: `Pack ${done.pack}: ${money(done.total)}`, tone: "good" });
  };

  const endOpening = () => {
    const ended = openingRef.current;
    setOpeningSheet(false);
    updateOpening(() => null);
    offerUndo("Pack opening ended", () => updateOpening((o) => o ?? ended));
  };

  // ---- binder mode: one photo of a whole page ----
  const grid = GRIDS[gridIdx];
  const photoOutput = usePhotoOutput({ targetResolution: CommonResolutions.UHD_4_3, qualityPrioritization: "quality" });

  const shoot = async () => {
    if (binderBusy) return;
    setBinderBusy(true);
    setStatus({ text: "Reading the page…" });
    try {
      const file = await photoOutput.capturePhotoToFile({ flashMode: "off" }, {});
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      const text = await PhotoRecognizer({ uri: file.filePath });
      const lines = rawLines(text);
      const cells = splitPage(lines, grid, file.width, file.height, pageRect.current);
      const results = await Promise.all(cells.map((c) => (c.length ? matchLines(c, settings.current.active, { pattern: settings.current.pattern || undefined }) : Promise.resolve(null))));
      const ps: Pocket[] = results.map((r) => {
        if (!r) return { options: [], chosen: -1, confident: false };
        const options = dedupe(r.best.map((b) => b.card)).slice(0, 8);
        const good = r.confident || r.nameConfident;
        return { options, chosen: good ? 0 : options.length ? 0 : -1, confident: r.confident };
      });
      pageCtx.current = {
        ctx: {
          mode: "binder", frameW: file.width, frameH: file.height, orientation: "", guide: pageRect.current ? { ...pageRect.current } : null,
          games: [...settings.current.active], pattern: settings.current.pattern || undefined, grid: grid.label, lines: compactLines(lines),
        },
        first: ps.map((p) => (p.chosen >= 0 ? p.options[p.chosen] ?? null : null)),
      };
      setPocketPrices(await getPrices(ps.flatMap((p) => p.options.map((c) => c.pid))));
      setPockets(ps);
      setStatus(null);
    } catch (e) {
      setStatus({ text: `Couldn't read that photo: ${(e as Error).message}`, tone: "warn" });
    } finally {
      setBinderBusy(false);
    }
  };

  const addPockets = async () => {
    if (!pockets) return;
    const page = pageCtx.current;
    if (page) {
      const finals = pockets.map((p) => (p.chosen >= 0 ? p.options[p.chosen] ?? null : null));
      if (finals.some((c, i) => c?.pid !== page.first[i]?.pid)) {
        report({ kind: "page", pockets: finals.map((c, i) => ({ guessed: cardRef(page.first[i]), correct: cardRef(c) })), ctx: page.ctx });
      }
      pageCtx.current = null;
    }
    const chosen = pockets.filter((p) => p.chosen >= 0 && p.options[p.chosen]);
    const opened = packTag();
    const scans: PendingScan[] = await Promise.all(chosen.map(async (p) => ({ ...(await toPending(p.options[p.chosen], p.options, p.confident)), opened })));
    setPending((xs) => [...scans, ...xs]);
    logScans(scans.map((p) => ({ pid: p.card.pid, game: p.card.game, finish: p.finish, condition: p.condition }))).catch(() => {});
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setPockets(null);
    setStatus({ text: `Added ${scans.length} cards from the page`, tone: "good" });
    offerUndo(`Added ${scans.length} from the page`, () => setPending((xs) => xs.filter((x) => !scans.includes(x))));
  };

  const restoreFromHistory = async (items: (CardRecord & { finish: string; condition: string })[]) => {
    const scans = await Promise.all(
      items.map(async (it) => ({ ...(await toPending(it, [], true)), finish: it.finish, condition: it.condition as Condition })),
    );
    setPending((xs) => [...scans, ...xs]);
  };

  const total = pending.reduce((sum, p) => sum + (priceOf(p.prices, p.finish) ?? 0), 0);
  const sorted = sellSort(pending, (p) => priceOf(p.prices, p.finish), sellAt);
  const shown = sellView === "list" ? sorted.list : sellView === "bulk" ? sorted.bulk : pending;

  if (!hasPermission) {
    return (
      <SafeAreaView style={[s.fill, s.center]}>
        <Text style={s.text}>The scanner needs your camera.</Text>
        <Pressable style={s.btn} onPress={requestPermission}>
          <Text style={s.btnText}>Allow camera</Text>
        </Pressable>
      </SafeAreaView>
    );
  }
  if (hasData === false) {
    return (
      <SafeAreaView style={[s.fill, s.center]}>
        <Text style={s.text}>Pick your games and download card data first.</Text>
        <Link href="/settings" style={[s.btn, s.btnText]}>Go to Settings</Link>
      </SafeAreaView>
    );
  }

  const live = focused && appActive && !paused && !fixing && !review && hasData === true;

  return (
    <View
      ref={rootRef}
      style={[s.fill, { backgroundColor: "black" }]}
      onLayout={measureGuide}
      // Tap to focus: taps that no button takes reach here. A short tap that barely moved focuses there.
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e) => { tapStart.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, t: Date.now() }; }}
      onResponderRelease={(e) => {
        const t = tapStart.current;
        tapStart.current = null;
        const { pageX, pageY } = e.nativeEvent;
        if (t && Date.now() - t.t < 600 && Math.hypot(pageX - t.x, pageY - t.y) < 20) focusAt(pageX, pageY);
      }}
    >
      {device && (
        <Camera
          ref={cameraRef}
          style={StyleSheet.absoluteFill}
          device={device}
          isActive={focused && appActive && hasData === true}
          // Not the default "device": held flat over a table, the phone can't tell which way it is turned, so
          // frames got marked upright when they were sideways, and text and art were read turned a quarter turn
          orientationSource="interface"
          outputs={binder ? [photoOutput] : [frameOutput]}
          torchMode={torch ? "on" : "off"}
          enableNativeZoomGesture
        />
      )}
      {focusRing && <FocusRing key={focusRing.key} x={focusRing.x} y={focusRing.y} onDone={() => setFocusRing(null)} />}
      {debug && showRaw && !binder && (
        <View style={[StyleSheet.absoluteFill, { zIndex: 50, elevation: 50 }]} pointerEvents="none">
          {debug.boxes.map((b, i) => (
            <View key={i} style={{ position: "absolute", left: b.x, top: b.y, width: b.width, height: b.height, borderWidth: 2, borderColor: b.kept ? "#3dff7a" : "#ff3d5a" }} />
          ))}
          <Text style={{ position: "absolute", left: 8, top: "52%", color: "#fff", backgroundColor: "rgba(0,0,0,0.7)", fontSize: 11, padding: 4 }}>{debug.info}</Text>
        </View>
      )}
      {!binder && live && (
        <TrackBox ref={trackBox} color={status?.tone === "good" ? C.good : status?.tone === "warn" ? C.warn : C.accent} />
      )}
      <SafeAreaView style={s.fill} edges={["top"]}>
        {/* Running tally */}
        <View style={s.tally}>
          <View>
            <Text style={s.tallyBig}>{money(total)}</Text>
            <Text style={s.dim}>{pending.length} card{pending.length === 1 ? "" : "s"} scanned</Text>
            <Pressable onPress={() => setPickBinder(true)} hitSlop={8} style={s.target} accessibilityLabel="Choose binder to save to">
              <MaterialCommunityIcons name="folder-outline" size={13} color={C.accent} />
              <Text style={s.targetText} numberOfLines={1}>{saveBinder ? `Into ${saveBinder}` : "No binder"} ▾</Text>
            </Pressable>
          </View>
          <View style={{ flexDirection: "row", gap: 16, alignItems: "center" }}>
            {pending.length > 0 && (
              <Pressable onPress={clearAll} hitSlop={8}>
                <Text style={s.dim}>Clear</Text>
              </Pressable>
            )}
            <GradButton small onPress={saveAll} disabled={!pending.length} label={saveBinder ? "Save to binder" : "Add to collection"} />
          </View>
        </View>

        {opening && openingSum && (
          <OpeningBar opening={opening} summary={openingSum} onOpen={() => setOpeningSheet(true)} onNext={nextPack} />
        )}

        {/* What is being scanned, then scanner tools; each a single scrolling row */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.chipScroll} contentContainerStyle={s.topRow}>
          {games.map((g) => (
            <Chip key={g} on={active.includes(g)} label={GAME_LABELS[g]}
              onPress={() => { setActive([g]); setMeta("scanGame", g).catch(() => {}); }} />
          ))}
          {active.some((g) => g === "pokemon") && (
            <Chip on={!!pattern} label={PATTERNS.find((p) => p.key === pattern)!.label}
              onPress={() => setPattern(PATTERNS[(PATTERNS.findIndex((p) => p.key === pattern) + 1) % PATTERNS.length].key)} />
          )}
          <Chip on={foil} label={foil ? "Foil" : "Non-foil"} onPress={() => setFoil(!foil)} />
          <Chip on label={condition} onPress={() => setCondition(CONDITIONS[(CONDITIONS.indexOf(condition) + 1) % CONDITIONS.length])} />
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.chipScroll} contentContainerStyle={s.topRow}>
          <Chip icon="flashlight" on={torch} label="Light" iconOnly onPress={() => setTorch(!torch)} />
          <Chip icon={paused ? "play" : "pause"} on={paused} label={paused ? "Paused" : "Pause"} iconOnly={!paused} onPress={() => setPaused(!paused)} />
          <Chip icon="book-open-page-variant-outline" on={binder} label="Binder page" onPress={() => { setBinder(!binder); setStatus(null); }} />
          {binder && <Chip on label={grid.label} onPress={() => { const n = (gridIdx + 1) % GRIDS.length; setGridIdx(n); setMeta("binderGrid", GRIDS[n].label).catch(() => {}); }} />}
          <Chip icon="package-variant" on={!!opening} label="Open packs"
            onPress={() => { if (!opening) updateOpening(() => startOpening()); setOpeningSheet(true); }} />
          <Chip icon="history" label="History" onPress={() => setHistory(true)} />
          <Chip icon="text-recognition" on={showRaw} label="Show text read" iconOnly onPress={() => setShowRaw(!showRaw)} />
        </ScrollView>

        {/* Card guide and live status */}
        {binder ? (
          <View style={s.guideWrap}>
            <View ref={pageRef} onLayout={measurePage} key={grid.label} style={[s.page, { aspectRatio: (63 * grid.cols) / (88 * grid.rows) }]} pointerEvents="none">
              {Array.from({ length: grid.rows }).map((_, r) => (
                <View key={r} style={{ flex: 1, flexDirection: "row" }}>
                  {Array.from({ length: grid.cols }).map((__, c) => <View key={c} style={s.pocketGuide} />)}
                </View>
              ))}
            </View>
            <View style={s.statusBox} pointerEvents="none">
              <Text style={s.statusText} numberOfLines={2}>{binderBusy ? "Reading the page…" : status?.text ?? `Fit the ${grid.label} page in the frame, then take the photo`}</Text>
            </View>
            <Pressable onPress={shoot} disabled={binderBusy} style={[s.shutter, binderBusy && { opacity: 0.4 }]} accessibilityLabel="Take photo of the page" hitSlop={10}>
              <View style={s.shutterInner} />
            </Pressable>
          </View>
        ) : (
        <View style={s.guideWrap} pointerEvents="box-none">
          <View ref={guideRef} onLayout={measureGuide} style={[s.guide, frameBorder(), tracking && live && { opacity: 0.35 }, status?.tone === "good" && sides(C.good), status?.tone === "warn" && sides(C.warn)]} />
          <View style={s.statusBox}>
            <Text style={s.statusText} numberOfLines={1}>
              {paused ? "Paused" : review ? "Waiting for you" : status?.text ?? "Hold a card in the frame"}
            </Text>
            {!!status?.read && live && <Text style={s.readText} numberOfLines={1}>{status.read}</Text>}
          </View>
          {lowLight && !torch && live && (
            <Pressable onPress={() => setTorch(true)} style={s.lowLight} pointerEvents="auto" accessibilityLabel="Turn on the light">
              <MaterialCommunityIcons name="weather-night" size={15} color="#1a1206" />
              <Text style={s.lowLightText}>Too dark to read cards. Tap for light</Text>
            </Pressable>
          )}
          {showRaw && !!raw && (
            <Text style={s.rawText} numberOfLines={10}>{raw}</Text>
          )}
          {flash && <ScanFlash key={flash.key} flash={flash} />}
        </View>
        )}

        {undo && (
          <View style={s.undoBar}>
            <Text style={s.undoText} numberOfLines={1}>{undo.label}</Text>
            <Pressable onPress={() => { undo.run(); setUndo(null); }} hitSlop={10}>
              <Text style={s.link}>Undo</Text>
            </Pressable>
          </View>
        )}

        {/* Scanned list */}
        <View style={[s.list, binder && { height: 0 }]}>
          {pending.length > 0 && (
            <View style={s.sellBar}>
              {([
                ["all", `All ${pending.length}`],
                ["list", `To list ${sorted.list.length} · ${money(sorted.listTotal)}`],
                ["bulk", `Bulk ${sorted.bulk.length} · ${money(sorted.bulkTotal)}`],
              ] as const).map(([k, text]) => (
                <Pressable key={k} onPress={() => setSellView(k)} hitSlop={6} accessibilityLabel={`Show ${k}`}
                  style={[s.sellChip, sellView === k && s.sellOn]}>
                  <Text style={[s.sellText, sellView === k && { color: C.onAccent }]} numberOfLines={1}>{text}</Text>
                </Pressable>
              ))}
            </View>
          )}
          <FlatList
            data={shown}
            keyExtractor={(p) => p.key}
            ListEmptyComponent={<Text style={[s.dim, { padding: 12, textAlign: "center" }]}>Scanned cards show up here</Text>}
            renderItem={({ item }) => (
              <Pressable onPress={() => setFixing(item)} style={s.row}>
                <CardImage card={item.card} width={32} />
                <View style={{ flex: 1 }}>
                  <Text style={s.rowName} numberOfLines={1}>{item.card.name}</Text>
                  <Text style={[s.rowSub, !item.confident && { color: C.warn }]} numberOfLines={1}>
                    {item.card.setName} · {item.card.number} · {item.finish} · {item.condition}
                    {!item.confident ? " · check printing" : ""}
                  </Text>
                </View>
                <Text style={s.rowPrice}>{money(priceOf(item.prices, item.finish))}</Text>
              </Pressable>
            )}
          />
        </View>
      </SafeAreaView>

      {/* Stop-and-ask panel */}
      {review && (
        <View style={s.reviewWrap}>
          <View style={s.review}>
            <Text style={s.reviewTitle}>Which card is this?</Text>
            <Text style={s.dim}>{describeRead(review.features)}</Text>
            <ScrollView style={{ maxHeight: 320 }} contentContainerStyle={{ gap: 4, paddingVertical: 8 }}>
              {review.options.map((c) => (
                <Pressable key={c.pid} onPress={() => pickFromReview(c)} style={({ pressed }) => [s.opt, pressed && { backgroundColor: C.line }]}>
                  <CardImage card={c} width={44} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.rowName} numberOfLines={1}>{c.name}</Text>
                    <Text style={s.rowSub} numberOfLines={1}>{GAME_LABELS[c.game]} · {c.setName} · {c.number}</Text>
                  </View>
                  <Text style={s.link}>Add</Text>
                </Pressable>
              ))}
            </ScrollView>
            <Pressable onPress={rescan} style={[s.btn, { alignItems: "center" }]}>
              <Text style={s.btnText}>Rescan</Text>
            </Pressable>
          </View>
        </View>
      )}

      {fixing && (
        <CardFixer
          scan={fixing}
          onClose={() => setFixing(null)}
          onChange={(p) => {
            if (p.card.pid !== fixing.card.pid) {
              report({ kind: "fixed", guessed: cardRef(fixing.card), correct: cardRef(p.card), options: fixing.alternatives.slice(0, 6).map(cardRef).filter((c) => !!c), ctx: fixing.ctx ?? null });
            }
            setPending((xs) => xs.map((x) => (x.key === p.key ? p : x)));
            setFixing(null);
          }}
          onRemove={() => {
            const removed = fixing;
            report({ kind: "removed", guessed: cardRef(removed.card), options: removed.alternatives.slice(0, 6).map(cardRef).filter((c) => !!c), ctx: removed.ctx ?? null });
            setPending((xs) => xs.filter((x) => x.key !== removed.key));
            gate.current.reset();
            setFixing(null);
            offerUndo(`Removed ${removed.card.name}`, () => setPending((xs) => [removed, ...xs]));
          }}
        />
      )}

      {pockets && (
        <BinderReview
          pockets={pockets}
          cols={grid.cols}
          prices={pocketPrices}
          foil={foil}
          onChange={(i, chosen) => setPockets((ps) => ps && ps.map((p, j) => (j === i ? { ...p, chosen, confident: chosen >= 0 ? (chosen === p.chosen ? p.confident : true) : p.confident } : p)))}
          onAdd={addPockets}
          onRetake={() => setPockets(null)}
        />
      )}
      {pickBinder && (
        <BinderPicker
          title="Save scanned cards to"
          current={saveBinder}
          onPick={(b) => { setSaveBinder(b); setMeta("scanBinder", b ?? "").catch(() => {}); setPickBinder(false); }}
          onClose={() => setPickBinder(false)}
        />
      )}
      {openingSheet && opening && openingSum && (
        <OpeningSheet
          opening={opening}
          summary={openingSum}
          onCost={(cost) => updateOpening((o) => o && { ...o, cost })}
          onEnd={endOpening}
          onClose={() => setOpeningSheet(false)}
        />
      )}
      {history && <ScanHistory onRestore={restoreFromHistory} onClose={() => setHistory(false)} />}
    </View>
  );
}

/** The cards on the scan list that were pulled in this opening. */
function pullsOf(scans: PendingScan[], o: Opening): Pull[] {
  return scans
    .filter((p) => p.opened?.id === o.id)
    .map((p) => ({ key: p.key, pack: p.opened!.pack, name: p.card.name, price: priceOf(p.prices, p.finish) }));
}

/** A short line on what the camera read, e.g. Read: "pikachu" · #25/165. */
function describeRead(f: Features): string {
  const name = f.names[0] ? `"${f.names[0]}"` : "no name";
  const num = f.numbers[0] ? `#${f.numbers[0].key}${f.numbers[0].total ? `/${f.numbers[0].total}` : ""}` : "no number";
  const set = f.setCodes[0] ? ` · ${f.setCodes[0]}` : "";
  return `Read: ${name} · ${num}${set}`;
}

function dedupe(cards: CardRecord[]) {
  const seen = new Set<number>();
  return cards.filter((c) => (seen.has(c.pid) ? false : (seen.add(c.pid), true)));
}

type IconName = ComponentProps<typeof MaterialCommunityIcons>["name"];

function Chip({ label, on, icon, iconOnly, onPress }: { label: string; on?: boolean; icon?: IconName; iconOnly?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, on && s.chipOn, iconOnly && { paddingHorizontal: 10 }]} hitSlop={4} accessibilityLabel={label}>
      {icon && <MaterialCommunityIcons name={icon} size={iconOnly ? 17 : 15} color={on ? C.onAccent : C.text} />}
      {!iconOnly && <Text style={[s.chipText, on && { color: C.onAccent, fontWeight: "700" }]} numberOfLines={1}>{label}</Text>}
    </Pressable>
  );
}

/** If the scanner fails to start, keep the rest of the app usable and show why. */
export function ErrorBoundary({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  return (
    <SafeAreaView style={[s.fill, s.center]}>
      <Text style={s.text}>The scanner hit a problem and stopped.</Text>
      <Text style={[s.dim, { textAlign: "center" }]} selectable numberOfLines={6}>{error.message}</Text>
      <Pressable style={s.btn} onPress={retry}>
        <Text style={s.btnText}>Try again</Text>
      </Pressable>
    </SafeAreaView>
  );
}

const s = themed(() => StyleSheet.create({
  fill: { flex: 1, backgroundColor: "transparent" },
  center: { alignItems: "center", justifyContent: "center", gap: 12, backgroundColor: C.bg, padding: 24 },
  text: { color: C.text, fontSize: 15 },
  dim: { color: C.dim, fontSize: 12 },
  link: { color: C.accent, fontWeight: "600" },
  btn: { backgroundColor: C.accent, paddingHorizontal: 18, paddingVertical: 12, borderRadius: L.pill },
  btnText: { color: C.onAccent, fontWeight: "600" },
  tally: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", backgroundColor: C.overlay, paddingHorizontal: 14, paddingVertical: 10, marginHorizontal: 10, marginTop: 6, borderRadius: Math.min(L.radius, 20), borderWidth: 1, borderColor: C.line },
  tallyBig: { color: C.text, fontSize: 28, ...display() },
  saveBtn: { backgroundColor: C.accent, paddingHorizontal: 12, paddingVertical: 8, borderRadius: L.pill },
  chipScroll: { flexGrow: 0 },
  topRow: { flexDirection: "row", gap: 6, paddingHorizontal: 10, paddingTop: 8 },
  chip: { flexDirection: "row", alignItems: "center", gap: 5, maxWidth: 170, paddingHorizontal: 12, paddingVertical: 7, borderRadius: Math.min(L.pill, 18), backgroundColor: C.overlay, borderWidth: 1, borderColor: C.line },
  chipOn: { backgroundColor: C.accent, borderColor: C.accent },
  chipText: { color: C.text, fontSize: 13 },
  guideWrap: { flex: 1, alignItems: "center", justifyContent: "center", paddingVertical: 8 },
  guide: { height: "78%", aspectRatio: 63 / 88, borderWidth: 3, borderRadius: Math.min(L.radius, 18) },
  statusBox: { marginTop: 8, backgroundColor: C.overlay, paddingHorizontal: 14, paddingVertical: 6, borderRadius: Math.min(L.pill, 16), alignItems: "center", maxWidth: "90%" },
  statusText: { color: C.text, fontWeight: "600" },
  lowLight: { marginTop: 8, flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "#ffd257", paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  lowLightText: { color: "#1a1206", fontWeight: "700", fontSize: 13 },
  readText: { color: C.dim, fontSize: 11 },
  page: { height: "72%", maxWidth: "94%", borderWidth: 2, borderColor: "rgba(255,255,255,0.75)", borderRadius: 10, overflow: "hidden" },
  pocketGuide: { flex: 1, borderWidth: StyleSheet.hairlineWidth, borderColor: "rgba(255,255,255,0.45)" },
  shutter: { marginTop: 12, width: 68, height: 68, borderRadius: 34, borderWidth: 4, borderColor: "white", alignItems: "center", justifyContent: "center" },
  shutterInner: { width: 52, height: 52, borderRadius: 26, backgroundColor: "white" },
  bigTag: { color: "#1a1206", fontWeight: "900", fontSize: 12, letterSpacing: 2, backgroundColor: "#ffd257", paddingHorizontal: 10, paddingVertical: 2, borderRadius: 999, overflow: "hidden" },
  checks: { flexDirection: "row", gap: 10, marginTop: 2 },
  check: { fontSize: 12, fontWeight: "700" },
  flash: { alignItems: "center", backgroundColor: C.overlay, padding: 12, borderRadius: 16, gap: 4, maxWidth: "80%" },
  flashImg: { borderRadius: 10, borderWidth: 3 },
  flashName: { color: C.text, fontWeight: "700", fontSize: 16 },
  flashPrice: { color: C.good, ...display() },
  target: { flexDirection: "row", alignItems: "center", gap: 3, marginTop: 2, maxWidth: 190 },
  targetText: { color: C.accent, fontSize: 12, fontWeight: "600" },
  undoBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, backgroundColor: C.raised, paddingHorizontal: 14, paddingVertical: 10 },
  undoText: { color: C.text, flex: 1 },
  sellBar: { flexDirection: "row", gap: 6, paddingHorizontal: 10, paddingTop: 8, paddingBottom: 4 },
  sellChip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: L.pill, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, flexShrink: 1 },
  sellOn: { backgroundColor: C.accent, borderColor: C.accent },
  sellText: { color: C.dim, fontSize: 12, fontWeight: "600" },
  rawText: { color: "#e0e0e0", fontSize: 10, marginTop: 6, backgroundColor: "rgba(0,0,0,0.75)", padding: 6, borderRadius: 6, maxWidth: "90%" },
  list: { height: "30%", backgroundColor: C.bg, borderTopLeftRadius: Math.min(L.radius, 22), borderTopRightRadius: Math.min(L.radius, 22), overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  rowImg: { width: 32, aspectRatio: 63 / 88, borderRadius: 3, backgroundColor: C.line },
  rowName: { color: C.text, fontWeight: "600", fontSize: 14 },
  rowSub: { color: C.dim, fontSize: 11 },
  rowPrice: { color: C.good, ...display() },
  reviewWrap: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "flex-end" },
  review: { backgroundColor: C.bg, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, gap: 4 },
  reviewTitle: { color: C.text, fontSize: 18, ...display() },
  opt: { flexDirection: "row", alignItems: "center", gap: 10, padding: 8, borderRadius: Math.min(L.radius, 16), backgroundColor: C.card },
  optImg: { width: 40, aspectRatio: 63 / 88, borderRadius: 3, backgroundColor: C.line },
}));

/** The card just scanned, shown big for a moment. A big pull ($20+) gets a gold burst and the parts of the card that were read. */
/** A ring that shrinks onto the tapped point, then fades. */
function FocusRing({ x, y, onDone }: { x: number; y: number; onDone: () => void }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 220, useNativeDriver: true }),
      Animated.delay(500),
      Animated.timing(v, { toValue: 2, duration: 250, useNativeDriver: true }),
    ]).start(onDone);
  }, [v, onDone]);
  const R = 34;
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute", left: x - R, top: y - R, width: R * 2, height: R * 2, borderRadius: R,
        borderWidth: 2, borderColor: "#ffd257", zIndex: 60, elevation: 60,
        opacity: v.interpolate({ inputRange: [0, 0.3, 1, 2], outputRange: [0, 1, 1, 0] }),
        transform: [{ scale: v.interpolate({ inputRange: [0, 1, 2], outputRange: [1.6, 1, 1] }) }],
      }}
    />
  );
}

function ScanFlash({ flash }: { flash: { card: CardRecord; price: number | null; sure: boolean; big: boolean; checks: ReturnType<typeof readChecks> | null } }) {
  const pop = useRef(new Animated.Value(flash.big ? 0.6 : 1)).current;
  const glow = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!flash.big) return;
    Animated.spring(pop, { toValue: 1, friction: 4, tension: 120, useNativeDriver: true }).start();
    Animated.loop(Animated.sequence([
      Animated.timing(glow, { toValue: 1, duration: 450, useNativeDriver: true }),
      Animated.timing(glow, { toValue: 0, duration: 450, useNativeDriver: true }),
    ])).start();
  }, [flash.big, pop, glow]);
  const gold = "#ffd257";
  return (
    <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]} pointerEvents="none">
      {flash.big && (
        <Animated.View style={{ position: "absolute", width: 300, height: 300, borderRadius: 150, backgroundColor: gold,
          opacity: glow.interpolate({ inputRange: [0, 1], outputRange: [0.12, 0.32] }), transform: [{ scale: glow.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.08] }) }] }} />
      )}
      <Animated.View style={[s.flash, flash.big && { borderWidth: 2, borderColor: gold }, { transform: [{ scale: pop }] }]}>
        {flash.big && <Text style={s.bigTag}>BIG PULL</Text>}
        <CardImage card={flash.card} width={flash.big ? 170 : 150} size="large"
          style={[s.flashImg, { borderColor: flash.big ? gold : flash.sure ? C.good : C.warn }]} />
        <Text style={s.flashName} numberOfLines={1}>{flash.card.name}</Text>
        <Text style={[s.flashPrice, flash.big && { color: gold }]}>{money(flash.price)}{flash.sure ? "" : " · check printing"}</Text>
        {flash.big && flash.checks && (
          <View style={s.checks}>
            {(["name", "number", "set"] as const).map((k) => (
              <Text key={k} style={[s.check, { color: flash.checks![k] ? C.good : C.dim }]}>
                {flash.checks![k] ? "✓" : "–"} {k === "name" ? "Name" : k === "number" ? "Number" : "Set"}
              </Text>
            ))}
          </View>
        )}
      </Animated.View>
    </View>
  );
}

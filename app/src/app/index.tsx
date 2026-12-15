import * as Haptics from "expo-haptics";
import { CardImage } from "../components/CardImage";
import { Link, useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { AppState, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Camera, CommonResolutions, useCameraDevice, useCameraPermission, useFrameOutput } from "react-native-vision-camera";
import { useTextRecognition, type Text as OcrText } from "react-native-vision-camera-ocr-plus";
import { scheduleOnRN } from "react-native-worklets";
import { CardFixer, type PendingScan } from "../components/CardFixer";
import { CONDITIONS, money, pickFinish, priceOf, type Condition } from "../lib/cards";
import { addToCollection, getMeta, getPrices, type CardRecord } from "../lib/db";
import { LiveScanGate } from "../lib/liveGate";
import type { Features, GameKey } from "../lib/match";
import { matchText } from "../lib/scanner";
import { enabledGames, GAME_LABELS, lastSync, sync } from "../lib/sync";
import { C } from "../lib/theme";

/** How long a card must read the same uncertain way before scanning stops to ask. */
const ASK_AFTER_MS = 900;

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
  const [condition, setCondition] = useState<Condition>("NM");
  const [torch, setTorch] = useState(false);
  const [status, setStatus] = useState<{ text: string; read?: string; tone?: "good" | "warn" } | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [pending, setPending] = useState<PendingScan[]>([]);
  const [fixing, setFixing] = useState<PendingScan | null>(null);
  const [showRaw, setShowRaw] = useState(false);
  const [raw, setRaw] = useState("");
  const showRawRef = useRef(false);
  showRawRef.current = showRaw;

  const gate = useRef(new LiveScanGate());
  const busy = useRef(false);
  const halted = useRef(false); // true while waiting for the user
  const unsure = useRef<{ key: string; since: number } | null>(null);
  const settings = useRef({ foil, condition, active });
  settings.current = { foil, condition, active };
  halted.current = paused || !!review || !!fixing;

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      const sub = AppState.addEventListener("change", (s) => setAppActive(s === "active"));
      (async () => {
        const g = await enabledGames();
        setGames(g);
        setActive((a) => (a.length ? a.filter((x) => g.includes(x)) : g));
        const ok = (await Promise.all(g.map((x) => getMeta(`catalog:${x}`)))).some(Boolean);
        setHasData(ok);
        const { checkedAt } = await lastSync();
        if (ok && (!checkedAt || Date.now() - new Date(checkedAt).getTime() > 20 * 3600e3)) {
          sync().catch(() => {}); // quiet daily price refresh; the Card data tab shows errors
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

  const add = useCallback(async (card: CardRecord, alternatives: CardRecord[], confident: boolean) => {
    const p = await toPending(card, alternatives, confident);
    setPending((xs) => [p, ...xs]);
    Haptics.notificationAsync(confident ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning);
    setStatus({ text: `Added ${card.name}`, tone: confident ? "good" : "warn" });
  }, [toPending]);

  // Runs on the JS thread for recognized frames; frames that arrive while busy or halted are dropped.
  const onText = useCallback(async (text: OcrText) => {
    if (busy.current || halted.current) return;
    if (gate.current.isQuiet()) {
      // Cooldown after an add: only note whether a card is still in view
      gate.current.push(text.blocks.length ? "in-view" : null, false);
      return;
    }
    busy.current = true;
    if (showRawRef.current) setRaw(text.resultText.slice(0, 400));
    try {
      const result = text.blocks.length ? await matchText(text, settings.current.active) : null;
      if (halted.current) return;
      if (!result) {
        gate.current.push(null, false);
        unsure.current = null;
        setStatus(null);
        return;
      }
      const { best, confident, nameConfident, features } = result;
      const top = best[0].card;
      const read = describeRead(features);

      if (confident || nameConfident) {
        unsure.current = null;
        const key = confident ? `p:${top.pid}` : `n:${top.norm}`;
        setStatus({ text: `${top.name}${confident ? "" : " (checking printing…)"}`, read });
        // Name and number both matched: one read is enough. Name only: wait for a second read.
        if (gate.current.push(key, true, Date.now(), confident ? 1 : 2, top.norm)) {
          // Name-only matches are added as the newest printing, marked to check
          await add(top, best.map((b) => b.card), confident);
        }
        return;
      }

      // Readable but not sure: wait briefly for a better frame, then stop and ask
      gate.current.push(`u:${top.pid}`, false);
      const key = top.norm;
      const now = Date.now();
      if (!unsure.current || unsure.current.key !== key) unsure.current = { key, since: now };
      setStatus({ text: `Reading… maybe ${top.name}`, read, tone: "warn" });
      if (now - unsure.current.since >= ASK_AFTER_MS) {
        unsure.current = null;
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        setReview({ options: dedupe(best.map((b) => b.card)).slice(0, 6), features });
      }
    } catch {
      // A bad frame is not worth interrupting the scan for
    } finally {
      busy.current = false;
    }
  }, [add]);

  const { scanText } = useTextRecognition({ language: "latin", frameSkipThreshold: 2, useLightweightMode: true });
  const frameOutput = useFrameOutput({
    pixelFormat: "rgb", // required by the OCR plugin on Android
    // Full-HD frames: small text (collector numbers, set codes, dark card frames) reads far better than at preview size
    targetResolution: CommonResolutions.FHD_16_9,
    enablePreviewSizedOutputBuffers: false,
    dropFramesWhileBusy: true,
    onFrame: (frame) => {
      "worklet";
      const result = scanText(frame);
      scheduleOnRN(onText, result);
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
    const options = review.options;
    setReview(null);
    await add(card, options, true);
    // Cooldown and duplicate hold apply to hand-picked cards too
    gate.current.markAdded(card.norm);
  };

  const saveAll = async () => {
    await addToCollection(
      pending.map((p) => ({ pid: p.card.pid, game: p.card.game, finish: p.finish, condition: p.condition, qty: 1, binder: null })),
    );
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setStatus({ text: `Saved ${pending.length} card${pending.length === 1 ? "" : "s"} to your collection`, tone: "good" });
    setPending([]);
    gate.current.reset();
  };

  const total = pending.reduce((sum, p) => sum + (priceOf(p.prices, p.finish) ?? 0), 0);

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
        <Link href="/settings" style={[s.btn, s.btnText]}>Go to Card data</Link>
      </SafeAreaView>
    );
  }

  const live = focused && appActive && !paused && !fixing && !review && hasData === true;

  return (
    <View style={[s.fill, { backgroundColor: "black" }]}>
      {device && (
        <Camera
          style={StyleSheet.absoluteFill}
          device={device}
          isActive={focused && appActive && hasData === true}
          outputs={[frameOutput]}
          torchMode={torch ? "on" : "off"}
          enableNativeTapToFocusGesture
          enableNativeZoomGesture
        />
      )}
      <SafeAreaView style={s.fill} edges={["top"]}>
        {/* Running tally */}
        <View style={s.tally}>
          <View>
            <Text style={s.tallyBig}>{money(total)}</Text>
            <Text style={s.dim}>{pending.length} card{pending.length === 1 ? "" : "s"} scanned</Text>
          </View>
          <View style={{ flexDirection: "row", gap: 16, alignItems: "center" }}>
            {pending.length > 0 && (
              <Pressable onPress={() => { setPending([]); gate.current.reset(); }} hitSlop={8}>
                <Text style={s.dim}>Clear</Text>
              </Pressable>
            )}
            <Pressable onPress={saveAll} disabled={!pending.length} style={[s.saveBtn, !pending.length && { opacity: 0.4 }]}>
              <Text style={s.btnText}>Add to collection</Text>
            </Pressable>
          </View>
        </View>

        <View style={s.topRow}>
          {games.map((g) => (
            <Chip key={g} on={active.includes(g)} label={GAME_LABELS[g]}
              onPress={() => setActive((a) => (a.includes(g) ? (a.length > 1 ? a.filter((x) => x !== g) : a) : [...a, g]))} />
          ))}
          <Chip on={foil} label={foil ? "Foil" : "Non-foil"} onPress={() => setFoil(!foil)} />
          <Chip on label={condition} onPress={() => setCondition(CONDITIONS[(CONDITIONS.indexOf(condition) + 1) % CONDITIONS.length])} />
          <Chip on={torch} label="Light" onPress={() => setTorch(!torch)} />
          <Chip on={paused} label={paused ? "Paused" : "Pause"} onPress={() => setPaused(!paused)} />
          <Chip on={showRaw} label="Text" onPress={() => setShowRaw(!showRaw)} />
        </View>

        {/* Card guide and live status */}
        <View style={s.guideWrap} pointerEvents="none">
          <View style={[s.guide, status?.tone === "good" && { borderColor: C.good }, status?.tone === "warn" && { borderColor: C.warn }]} />
          <View style={s.statusBox}>
            <Text style={s.statusText} numberOfLines={1}>
              {paused ? "Paused" : review ? "Waiting for you" : status?.text ?? "Hold a card in the frame"}
            </Text>
            {!!status?.read && live && <Text style={s.readText} numberOfLines={1}>{status.read}</Text>}
          </View>
          {showRaw && !!raw && (
            <Text style={s.rawText} numberOfLines={10}>{raw}</Text>
          )}
        </View>

        {/* Scanned list */}
        <View style={s.list}>
          <FlatList
            data={pending}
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
            setPending((xs) => xs.map((x) => (x.key === p.key ? p : x)));
            setFixing(null);
          }}
          onRemove={() => {
            setPending((xs) => xs.filter((x) => x.key !== fixing.key));
            gate.current.reset();
            setFixing(null);
          }}
        />
      )}
    </View>
  );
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

function Chip({ label, on, onPress }: { label: string; on?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, on && s.chipOn]} hitSlop={4}>
      <Text style={s.chipText}>{label}</Text>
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

const s = StyleSheet.create({
  fill: { flex: 1, backgroundColor: "transparent" },
  center: { alignItems: "center", justifyContent: "center", gap: 12, backgroundColor: C.bg, padding: 24 },
  text: { color: C.text, fontSize: 15 },
  dim: { color: C.dim, fontSize: 12 },
  link: { color: C.accent, fontWeight: "600" },
  btn: { backgroundColor: C.accent, paddingHorizontal: 18, paddingVertical: 12, borderRadius: 10 },
  btnText: { color: "white", fontWeight: "600" },
  tally: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", backgroundColor: "rgba(20,22,28,0.92)", paddingHorizontal: 14, paddingVertical: 8 },
  tallyBig: { color: C.good, fontSize: 24, fontWeight: "700" },
  saveBtn: { backgroundColor: C.accent, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  topRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, paddingHorizontal: 10, paddingTop: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: "rgba(0,0,0,0.55)", borderWidth: 1, borderColor: "rgba(255,255,255,0.2)" },
  chipOn: { backgroundColor: "rgba(79,140,255,0.85)", borderColor: C.accent },
  chipText: { color: "white", fontSize: 13 },
  guideWrap: { flex: 1, alignItems: "center", justifyContent: "center", paddingVertical: 8 },
  guide: { height: "78%", aspectRatio: 63 / 88, borderWidth: 2, borderColor: "rgba(255,255,255,0.7)", borderRadius: 14 },
  statusBox: { marginTop: 8, backgroundColor: "rgba(0,0,0,0.7)", paddingHorizontal: 12, paddingVertical: 5, borderRadius: 8, alignItems: "center", maxWidth: "90%" },
  statusText: { color: "white", fontWeight: "600" },
  readText: { color: C.dim, fontSize: 11 },
  rawText: { color: "#e0e0e0", fontSize: 10, marginTop: 6, backgroundColor: "rgba(0,0,0,0.75)", padding: 6, borderRadius: 6, maxWidth: "90%" },
  list: { height: "30%", backgroundColor: "rgba(20,22,28,0.95)" },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  rowImg: { width: 32, aspectRatio: 63 / 88, borderRadius: 3, backgroundColor: C.line },
  rowName: { color: C.text, fontWeight: "600", fontSize: 14 },
  rowSub: { color: C.dim, fontSize: 11 },
  rowPrice: { color: C.good, fontWeight: "600" },
  reviewWrap: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "flex-end" },
  review: { backgroundColor: C.bg, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, gap: 4 },
  reviewTitle: { color: C.text, fontSize: 18, fontWeight: "700" },
  opt: { flexDirection: "row", alignItems: "center", gap: 10, padding: 8, borderRadius: 8, backgroundColor: C.card },
  optImg: { width: 40, aspectRatio: 63 / 88, borderRadius: 3, backgroundColor: C.line },
});

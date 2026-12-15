import * as Haptics from "expo-haptics";
import { Link, useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { AppState, FlatList, Image, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Camera, useCameraDevice, useCameraPermission, useFrameOutput } from "react-native-vision-camera";
import { useTextRecognition, type Text as OcrText } from "react-native-vision-camera-ocr-plus";
import { scheduleOnRN } from "react-native-worklets";
import { CardFixer, type PendingScan } from "../components/CardFixer";
import { CONDITIONS, imageUrl, money, pickFinish, priceOf, type Condition } from "../lib/cards";
import { addToCollection, getMeta, getPrices, type CardRecord } from "../lib/db";
import { LiveScanGate } from "../lib/liveGate";
import type { GameKey } from "../lib/match";
import { matchText } from "../lib/scanner";
import { enabledGames, GAME_LABELS, lastSync, sync } from "../lib/sync";
import { C } from "../lib/theme";

/**
 * Live scanner: the camera reads text continuously and cards are added to the
 * tray as soon as they are recognized. No shutter button.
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
  const [guess, setGuess] = useState<{ card: CardRecord; confident: boolean; alternatives: CardRecord[] } | null>(null);
  const [pending, setPending] = useState<PendingScan[]>([]);
  const [fixing, setFixing] = useState<PendingScan | null>(null);

  const gate = useRef(new LiveScanGate());
  const busy = useRef(false);
  const settings = useRef({ foil, condition, active });
  settings.current = { foil, condition, active };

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
      key: `${Date.now()}-${card.pid}`,
      card,
      alternatives,
      confident,
      finish: pickFinish(prices, settings.current.foil),
      condition: settings.current.condition,
      prices,
    };
  }, []);

  // Runs on the JS thread for each recognized frame (frames arriving while busy are dropped).
  const onText = useCallback(async (text: OcrText) => {
    if (busy.current) return;
    busy.current = true;
    try {
      if (!text.blocks.length) {
        gate.current.push(null, false);
        setGuess(null);
        return;
      }
      const { best, confident } = await matchText(text, settings.current.active);
      const top = best[0]?.card ?? null;
      setGuess(top ? { card: top, confident, alternatives: best.map((b) => b.card) } : null);
      if (gate.current.push(top?.pid ?? null, confident) && top) {
        const p = await toPending(top, best.map((b) => b.card), true);
        setPending((xs) => [p, ...xs]);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
    } catch {
      // A bad frame is not worth interrupting the scan for
    } finally {
      busy.current = false;
    }
  }, [toPending]);

  const { scanText } = useTextRecognition({ language: "latin", frameSkipThreshold: 4, useLightweightMode: true });
  const frameOutput = useFrameOutput({
    pixelFormat: "rgb", // required by the OCR plugin on Android
    onFrame: (frame) => {
      "worklet";
      const result = scanText(frame);
      scheduleOnRN(onText, result);
      frame.dispose();
    },
  });

  // Add the current best guess by hand when it isn't sure enough to add itself
  const addGuess = async () => {
    if (!guess) return;
    const p = await toPending(guess.card, guess.alternatives, guess.confident);
    setPending((xs) => [p, ...xs]);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
  };

  const saveAll = async () => {
    await addToCollection(
      pending.map((p) => ({ pid: p.card.pid, game: p.card.game, finish: p.finish, condition: p.condition, qty: 1, binder: null })),
    );
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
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

  const live = focused && appActive && !paused && !fixing && hasData === true;

  return (
    <View style={[s.fill, { backgroundColor: "black" }]}>
      {device && (
        <Camera
          style={StyleSheet.absoluteFill}
          device={device}
          isActive={live}
          outputs={[frameOutput]}
          torchMode={torch ? "on" : "off"}
          enableNativeTapToFocusGesture
          enableNativeZoomGesture
        />
      )}
      <SafeAreaView style={s.fill} edges={["top"]}>
        <View style={s.topRow}>
          {games.map((g) => (
            <Chip key={g} on={active.includes(g)} label={GAME_LABELS[g]}
              onPress={() => setActive((a) => (a.includes(g) ? (a.length > 1 ? a.filter((x) => x !== g) : a) : [...a, g]))} />
          ))}
        </View>
        <View style={s.topRow}>
          <Chip on={foil} label={foil ? "Foil" : "Non-foil"} onPress={() => setFoil(!foil)} />
          <Chip on label={condition} onPress={() => setCondition(CONDITIONS[(CONDITIONS.indexOf(condition) + 1) % CONDITIONS.length])} />
          <Chip on={torch} label="Light" onPress={() => setTorch(!torch)} />
          <Chip on={paused} label={paused ? "Paused" : "Pause"} onPress={() => setPaused(!paused)} />
        </View>

        <View style={s.guideWrap} pointerEvents="box-none">
          <View style={[s.guide, guess?.confident && { borderColor: C.good }]} pointerEvents="none" />
          {paused ? (
            <Text style={s.hint}>Paused</Text>
          ) : guess ? (
            <Pressable onPress={addGuess} style={s.guessBox}>
              <Text style={s.guessText} numberOfLines={1}>
                {guess.card.name} · {guess.card.setAbbr} {guess.card.number}
              </Text>
              {!guess.confident && <Text style={s.guessSub}>Not sure. Tap to add anyway</Text>}
            </Pressable>
          ) : (
            <Text style={s.hint}>Hold a card in the frame</Text>
          )}
        </View>

        {pending.length > 0 && (
          <View style={s.tray}>
            <View style={s.trayHead}>
              <Text style={s.text}>{pending.length} scanned · {money(total)}</Text>
              <View style={{ flexDirection: "row", gap: 16 }}>
                <Pressable onPress={() => { setPending([]); gate.current.reset(); }}><Text style={s.dim}>Clear</Text></Pressable>
                <Pressable onPress={saveAll}><Text style={s.link}>Add to collection</Text></Pressable>
              </View>
            </View>
            <FlatList
              horizontal
              data={pending}
              keyExtractor={(p) => p.key}
              contentContainerStyle={{ gap: 8, paddingHorizontal: 8 }}
              renderItem={({ item }) => (
                <Pressable onPress={() => setFixing(item)} style={[s.tile, !item.confident && { borderColor: C.warn }]}>
                  <Image source={{ uri: imageUrl(item.card) }} style={s.thumb} />
                  <Text style={s.tileName} numberOfLines={1}>{item.card.name}</Text>
                  <Text style={s.tileSub} numberOfLines={1}>{item.card.setAbbr} {item.card.number} · {item.finish}</Text>
                  <Text style={s.tilePrice}>{money(priceOf(item.prices, item.finish))}</Text>
                </Pressable>
              )}
            />
          </View>
        )}
      </SafeAreaView>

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

function Chip({ label, on, onPress }: { label: string; on?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, on && s.chipOn]}>
      <Text style={s.chipText}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1, backgroundColor: "transparent" },
  center: { alignItems: "center", justifyContent: "center", gap: 12, backgroundColor: C.bg, padding: 24 },
  text: { color: C.text, fontSize: 15 },
  dim: { color: C.dim },
  link: { color: C.accent, fontWeight: "600" },
  btn: { backgroundColor: C.accent, paddingHorizontal: 18, paddingVertical: 12, borderRadius: 10 },
  btnText: { color: "white", fontWeight: "600" },
  topRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, paddingHorizontal: 10, paddingTop: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: "rgba(0,0,0,0.55)", borderWidth: 1, borderColor: "rgba(255,255,255,0.2)" },
  chipOn: { backgroundColor: "rgba(79,140,255,0.85)", borderColor: C.accent },
  chipText: { color: "white", fontSize: 13 },
  guideWrap: { flex: 1, alignItems: "center", justifyContent: "center" },
  guide: { width: "70%", aspectRatio: 63 / 88, borderWidth: 2, borderColor: "rgba(255,255,255,0.7)", borderRadius: 14 },
  hint: { color: "white", marginTop: 10, backgroundColor: "rgba(0,0,0,0.6)", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  guessBox: { marginTop: 10, backgroundColor: "rgba(0,0,0,0.7)", paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, alignItems: "center", maxWidth: "85%" },
  guessText: { color: "white", fontWeight: "600" },
  guessSub: { color: C.warn, fontSize: 12 },
  tray: { backgroundColor: "rgba(20,22,28,0.95)", paddingVertical: 8 },
  trayHead: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 12, paddingBottom: 6 },
  tile: { width: 96, backgroundColor: C.card, borderRadius: 8, padding: 4, borderWidth: 1, borderColor: "transparent" },
  thumb: { width: "100%", aspectRatio: 63 / 88, borderRadius: 4, backgroundColor: C.line },
  tileName: { color: C.text, fontSize: 11, marginTop: 2 },
  tileSub: { color: C.dim, fontSize: 10 },
  tilePrice: { color: C.good, fontSize: 12, fontWeight: "600" },
});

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

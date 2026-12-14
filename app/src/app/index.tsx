import { CameraView, useCameraPermissions } from "expo-camera";
import { File } from "expo-file-system";
import * as Haptics from "expo-haptics";
import { Link, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Image, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { CardFixer, type PendingScan } from "../components/CardFixer";
import { CONDITIONS, money, pickFinish, priceOf, type Condition, imageUrl } from "../lib/cards";
import { addToCollection, getMeta, getPrices } from "../lib/db";
import type { GameKey } from "../lib/match";
import { scanPhoto } from "../lib/scanner";
import { enabledGames, GAME_LABELS, lastSync, sync } from "../lib/sync";
import { C } from "../lib/theme";

type Mode = "single" | "binder";

export default function Scan() {
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const [focused, setFocused] = useState(true);
  const [games, setGames] = useState<GameKey[]>([]);
  const [active, setActive] = useState<GameKey[]>([]);
  const [hasData, setHasData] = useState<boolean | null>(null);
  const [mode, setMode] = useState<Mode>("single");
  const [foil, setFoil] = useState(false);
  const [condition, setCondition] = useState<Condition>("NM");
  const [torch, setTorch] = useState(false);
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState("");
  const [pending, setPending] = useState<PendingScan[]>([]);
  const [fixing, setFixing] = useState<PendingScan | null>(null);
  const runningRef = useRef(false);
  const settings = useRef({ foil, condition, active });
  settings.current = { foil, condition, active };

  // Reload games when coming back from the Card data tab; refresh prices once a day
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      (async () => {
        const g = await enabledGames();
        setGames(g);
        setActive((a) => (a.length ? a.filter((x) => g.includes(x)) : g));
        const ok = (await Promise.all(g.map((x) => getMeta(`catalog:${x}`)))).some(Boolean);
        setHasData(ok);
        const { checkedAt } = await lastSync();
        if (ok && (!checkedAt || Date.now() - new Date(checkedAt).getTime() > 20 * 3600e3)) {
          sync().catch(() => {}); // quiet background refresh; Card data tab shows errors
        }
      })();
      return () => {
        setFocused(false);
        runningRef.current = false;
        setRunning(false);
      };
    }, []),
  );

  const scanOnce = useCallback(async (): Promise<PendingScan | null> => {
    const cam = camera.current;
    if (!cam) return null;
    const photo = await cam.takePictureAsync({ quality: 0.6, shutterSound: false });
    try {
      const { best, confident } = await scanPhoto(photo.uri, settings.current.active);
      if (!best.length) return null;
      const card = best[0].card;
      const prices = (await getPrices([card.pid])).get(card.pid);
      return {
        key: `${Date.now()}-${card.pid}`,
        card,
        alternatives: best.map((b) => b.card),
        confident,
        finish: pickFinish(prices, settings.current.foil),
        condition: settings.current.condition,
        prices,
      };
    } finally {
      try {
        new File(photo.uri).delete();
      } catch {}
    }
  }, []);

  const addPending = (p: PendingScan) => {
    setPending((xs) => [p, ...xs]);
    Haptics.notificationAsync(p.confident ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning);
  };

  const shoot = async () => {
    if (busy) return;
    setBusy(true);
    setHint("Reading card…");
    try {
      const p = await scanOnce();
      if (p) {
        addPending(p);
        setHint(p.confident ? "" : "Not sure — tap the card below to check it");
      } else setHint("Couldn't read a card. Fill the frame and avoid glare.");
    } catch (e: any) {
      setHint(`Scan failed: ${e?.message ?? e}`);
    } finally {
      setBusy(false);
    }
  };

  // Binder mode: keep scanning; add a card once it reads the same twice in a row,
  // and don't add it again until a different card (or nothing) is seen.
  const loop = async () => {
    let lastSeen: number | null = null;
    let lastAdded: number | null = null;
    while (runningRef.current) {
      try {
        const p = await scanOnce();
        const pid = p?.confident ? p.card.pid : null;
        if (pid == null) {
          lastSeen = null;
          if (!p) lastAdded = null;
          setHint("Looking for a card…");
        } else if (pid === lastSeen && pid !== lastAdded) {
          addPending(p!);
          lastAdded = pid;
          setHint(`Added ${p!.card.name}. Next card…`);
        } else {
          lastSeen = pid;
        }
      } catch (e: any) {
        setHint(`Scan failed: ${e?.message ?? e}`);
        await new Promise((r) => setTimeout(r, 800));
      }
    }
  };

  const toggleRun = () => {
    const next = !running;
    runningRef.current = next;
    setRunning(next);
    setHint(next ? "Looking for a card…" : "");
    if (next) loop();
  };

  const saveAll = async () => {
    await addToCollection(
      pending.map((p) => ({ pid: p.card.pid, game: p.card.game, finish: p.finish, condition: p.condition, qty: 1, binder: null })),
    );
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setHint(`Saved ${pending.length} card${pending.length === 1 ? "" : "s"} to your collection`);
    setPending([]);
  };

  const total = pending.reduce((sum, p) => sum + (priceOf(p.prices, p.finish) ?? 0), 0);

  if (!permission) return <View style={s.fill} />;
  if (!permission.granted) {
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

  return (
    <View style={s.fill}>
      {focused && (
        <CameraView ref={camera} style={StyleSheet.absoluteFill} facing="back" enableTorch={torch} autofocus="on" animateShutter={false} />
      )}
      <SafeAreaView style={s.fill} edges={["top"]}>
        {/* Controls */}
        <View style={s.topRow}>
          {games.map((g) => (
            <Chip key={g} on={active.includes(g)} label={GAME_LABELS[g]}
              onPress={() => setActive((a) => (a.includes(g) ? (a.length > 1 ? a.filter((x) => x !== g) : a) : [...a, g]))} />
          ))}
        </View>
        <View style={s.topRow}>
          <Chip on={mode === "single"} label="Single" onPress={() => { runningRef.current = false; setRunning(false); setMode("single"); }} />
          <Chip on={mode === "binder"} label="Binder" onPress={() => setMode("binder")} />
          <Chip on={foil} label={foil ? "Foil" : "Non-foil"} onPress={() => setFoil(!foil)} />
          <Chip on label={condition} onPress={() => setCondition(CONDITIONS[(CONDITIONS.indexOf(condition) + 1) % CONDITIONS.length])} />
          <Chip on={torch} label="Light" onPress={() => setTorch(!torch)} />
        </View>

        {/* Card guide */}
        <View style={s.guideWrap} pointerEvents="none">
          <View style={[s.guide, running && { borderColor: C.good }]} />
          {!!hint && <Text style={s.hint}>{hint}</Text>}
        </View>

        {/* Shutter */}
        <View style={s.shutterRow}>
          {mode === "single" ? (
            <Pressable onPress={shoot} style={s.shutter} disabled={busy}>
              {busy ? <ActivityIndicator color="white" /> : <View style={s.shutterDot} />}
            </Pressable>
          ) : (
            <Pressable onPress={toggleRun} style={[s.runBtn, running && { backgroundColor: C.bad }]}>
              <Text style={s.btnText}>{running ? "Stop" : "Start binder scan"}</Text>
            </Pressable>
          )}
        </View>

        {/* Tray */}
        {pending.length > 0 && (
          <View style={s.tray}>
            <View style={s.trayHead}>
              <Text style={s.text}>{pending.length} scanned · {money(total)}</Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Pressable onPress={() => setPending([])}><Text style={s.dim}>Clear</Text></Pressable>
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
                  <Text style={s.tileSub} numberOfLines={1}>{item.card.setAbbr} {item.card.number}</Text>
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
  shutterRow: { alignItems: "center", paddingBottom: 12 },
  shutter: { width: 72, height: 72, borderRadius: 36, borderWidth: 4, borderColor: "white", alignItems: "center", justifyContent: "center" },
  shutterDot: { width: 54, height: 54, borderRadius: 27, backgroundColor: "white" },
  runBtn: { backgroundColor: C.accent, paddingHorizontal: 22, paddingVertical: 14, borderRadius: 28 },
  tray: { backgroundColor: "rgba(20,22,28,0.95)", paddingVertical: 8 },
  trayHead: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 12, paddingBottom: 6 },
  tile: { width: 96, backgroundColor: C.card, borderRadius: 8, padding: 4, borderWidth: 1, borderColor: "transparent" },
  thumb: { width: "100%", aspectRatio: 63 / 88, borderRadius: 4, backgroundColor: C.line },
  tileName: { color: C.text, fontSize: 11, marginTop: 2 },
  tileSub: { color: C.dim, fontSize: 10 },
  tilePrice: { color: C.good, fontSize: 12, fontWeight: "600" },
});

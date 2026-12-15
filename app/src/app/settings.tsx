import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { DEFAULT_FEEDBACK, loadFeedback, saveFeedback, scanFeedback, type FeedbackPrefs } from "../lib/feedback";
import { storedCounts } from "../lib/db";
import type { GameKey } from "../lib/match";
import { ALL_GAMES, enabledGames, GAME_LABELS, lastSync, setEnabledGames, sync } from "../lib/sync";
import { C } from "../lib/theme";

export default function Settings() {
  const [games, setGames] = useState<GameKey[]>([]);
  const [status, setStatus] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<{ pricesAsOf: string | null; checkedAt: string | null }>({ pricesAsOf: null, checkedAt: null });

  const [fb, setFb] = useState<FeedbackPrefs>(DEFAULT_FEEDBACK);
  const [counts, setCounts] = useState<Record<string, { cards: number; sets: number }>>({});

  const refreshInfo = useCallback(async () => {
    setGames(await enabledGames());
    setInfo(await lastSync());
    setFb(await loadFeedback());
    setCounts(await storedCounts());
  }, []);

  const setFeedback = async (patch: Partial<FeedbackPrefs>) => {
    const next = { ...fb, ...patch };
    setFb(next);
    await saveFeedback(next);
    if (patch.sound || patch.vibrate) scanFeedback("sure"); // let you hear or feel it
  };
  useEffect(() => {
    refreshInfo();
  }, [refreshInfo]);

  const run = async (force = false) => {
    setBusy(true);
    try {
      await sync(setStatus, force);
    } catch (e: any) {
      setStatus(`Failed: ${e?.message ?? e}`);
    } finally {
      setBusy(false);
      refreshInfo();
    }
  };

  const toggle = async (g: GameKey) => {
    const next = games.includes(g) ? games.filter((x) => x !== g) : [...games, g];
    setGames(next);
    await setEnabledGames(next);
  };

  return (
    <ScrollView style={{ backgroundColor: C.bg }} contentContainerStyle={s.page}>
      <Text style={s.h}>Games</Text>
      <Text style={s.dim}>Each game's cards are stored on your phone so scanning works offline.</Text>
      <View style={s.row}>
        {ALL_GAMES.map((g) => (
          <Pressable key={g} onPress={() => toggle(g)} style={[s.chip, games.includes(g) && s.chipOn]}>
            <Text style={s.chipText}>{GAME_LABELS[g]}</Text>
          </Pressable>
        ))}
      </View>

      <Pressable disabled={busy || !games.length} onPress={() => run(false)} style={[s.btn, (busy || !games.length) && { opacity: 0.5 }]}>
        <Text style={s.btnText}>{info.checkedAt ? "Update card data and prices" : "Download card data"}</Text>
      </Pressable>
      {busy && <ActivityIndicator color={C.accent} style={{ marginTop: 12 }} />}
      {!!status && <Text style={[s.dim, { marginTop: 8 }]}>{status}</Text>}

      <View style={s.box}>
        <Text style={s.dim}>Prices as of: {info.pricesAsOf ? new Date(info.pricesAsOf).toLocaleString() : "not downloaded yet"}</Text>
        <Text style={s.dim}>Last checked: {info.checkedAt ? new Date(info.checkedAt).toLocaleString() : "never"}</Text>
        {games.map((g) => (
          <Text key={g} style={s.dim}>
            {GAME_LABELS[g]} on this phone: {counts[g] ? `${counts[g].cards.toLocaleString()} cards in ${counts[g].sets.toLocaleString()} sets` : "not downloaded"}
          </Text>
        ))}
      </View>

      <Pressable disabled={busy} onPress={() => run(true)} style={s.linkBtn}>
        <Text style={s.link}>Re-download everything</Text>
      </Pressable>

      <Text style={[s.h, { marginTop: 20 }]}>When a card scans</Text>
      <Setting label="Beep" detail="One high beep when sure, two low beeps when you should check the printing" on={fb.sound} onPress={() => setFeedback({ sound: !fb.sound })} />
      <Setting label="Vibrate" on={fb.vibrate} onPress={() => setFeedback({ vibrate: !fb.vibrate })} />
      <Setting label="Show the card" detail="The scanned card appears big for a moment" on={fb.flash} onPress={() => setFeedback({ flash: !fb.flash })} />

      <Text style={[s.dim, { marginTop: 24 }]}>
        Japanese Pokémon cards are listed by TCGplayer under their English names. Cards in other languages are found by
        the set code and collector number printed at the bottom.
      </Text>
      <Text style={[s.dim, { marginTop: 12 }]}>
        Prices are TCGplayer market prices (near mint), refreshed daily via tcgcsv.com. Magic images from Scryfall.
      </Text>
      <Pressable onPress={() => Linking.openURL("https://tcgcsv.com")}>
        <Text style={s.link}>Thanks, tcgcsv.com</Text>
      </Pressable>
    </ScrollView>
  );
}

function Setting({ label, detail, on, onPress }: { label: string; detail?: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={s.setting} accessibilityRole="switch" accessibilityState={{ checked: on }} accessibilityLabel={label}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={s.chipText}>{label}</Text>
        {!!detail && <Text style={[s.dim, { fontSize: 12 }]}>{detail}</Text>}
      </View>
      <View style={[s.switch, on && s.switchOn]}>
        <View style={[s.knob, on && { alignSelf: "flex-end" }]} />
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  setting: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.card, padding: 12, borderRadius: 10 },
  switch: { width: 44, height: 26, borderRadius: 13, backgroundColor: C.line, padding: 3, justifyContent: "center" },
  switchOn: { backgroundColor: C.accent },
  knob: { width: 20, height: 20, borderRadius: 10, backgroundColor: "white" },
  page: { padding: 16, gap: 8 },
  h: { color: C.text, fontSize: 18, fontWeight: "600" },
  dim: { color: C.dim },
  row: { flexDirection: "row", gap: 8, marginVertical: 8, flexWrap: "wrap" },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, borderWidth: 1, borderColor: C.line },
  chipOn: { backgroundColor: C.accent, borderColor: C.accent },
  chipText: { color: C.text },
  btn: { backgroundColor: C.accent, padding: 14, borderRadius: 10, alignItems: "center", marginTop: 8 },
  btnText: { color: "white", fontWeight: "600" },
  box: { backgroundColor: C.card, padding: 12, borderRadius: 10, marginTop: 16, gap: 4 },
  linkBtn: { paddingVertical: 10 },
  link: { color: C.accent },
});

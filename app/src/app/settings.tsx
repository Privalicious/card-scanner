import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { GameKey } from "../lib/match";
import { ALL_GAMES, enabledGames, GAME_LABELS, lastSync, setEnabledGames, sync } from "../lib/sync";
import { C } from "../lib/theme";

export default function Settings() {
  const [games, setGames] = useState<GameKey[]>([]);
  const [status, setStatus] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<{ pricesAsOf: string | null; checkedAt: string | null }>({ pricesAsOf: null, checkedAt: null });

  const refreshInfo = useCallback(async () => {
    setGames(await enabledGames());
    setInfo(await lastSync());
  }, []);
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
      <Text style={s.h}>Games to scan</Text>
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
      </View>

      <Pressable disabled={busy} onPress={() => run(true)} style={s.linkBtn}>
        <Text style={s.link}>Re-download everything</Text>
      </Pressable>

      <Text style={[s.dim, { marginTop: 24 }]}>
        Prices are TCGplayer market prices (near mint), refreshed daily via tcgcsv.com. Magic images from Scryfall.
      </Text>
      <Pressable onPress={() => Linking.openURL("https://tcgcsv.com")}>
        <Text style={s.link}>Thanks, tcgcsv.com</Text>
      </Pressable>
    </ScrollView>
  );
}

const s = StyleSheet.create({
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

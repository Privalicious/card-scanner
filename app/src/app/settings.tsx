import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { DEFAULT_FEEDBACK, DEFAULT_SCAN_PAUSE, loadFeedback, loadScanPause, saveScanPause, SCAN_PAUSES, saveFeedback, scanFeedback, type FeedbackPrefs } from "../lib/feedback";
import { clearScanReports, countScanReports, listScanReports, storedCounts } from "../lib/db";
import { reportFile } from "../lib/scanReport";
import { useFocusEffect } from "expo-router";
import { DEFAULT_SELL_THRESHOLD, loadSellThreshold, saveSellThreshold, SELL_THRESHOLDS } from "../lib/sell";
import type { GameKey } from "../lib/match";
import { ALL_GAMES, enabledGames, GAME_LABELS, lastSync, setEnabledGames, sync } from "../lib/sync";
import { LinearGradient } from "expo-linear-gradient";
import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { makeBackup, readBackup, restoreBackup } from "../lib/backup";
import { useLook } from "../lib/lookContext";
import { C, display, L, label, LOOKS, THEME_ORDER, themed, type ThemeName } from "../lib/theme";

export default function Settings() {
  const [games, setGames] = useState<GameKey[]>([]);
  const [status, setStatus] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<{ pricesAsOf: string | null; checkedAt: string | null }>({ pricesAsOf: null, checkedAt: null });

  const [fb, setFb] = useState<FeedbackPrefs>(DEFAULT_FEEDBACK);
  const [sellAt, setSellAt] = useState(DEFAULT_SELL_THRESHOLD);
  const [pause, setPause] = useState(DEFAULT_SCAN_PAUSE);
  useEffect(() => { loadScanPause().then(setPause).catch(() => {}); }, []);
  useEffect(() => { loadSellThreshold().then(setSellAt).catch(() => {}); }, []);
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

  // Scan reports: what the scanner read whenever a scan was corrected, to send in and turn into fixes
  const [reports, setReports] = useState(0);
  const [reportMsg, setReportMsg] = useState("");
  useFocusEffect(useCallback(() => { countScanReports().then(setReports).catch(() => {}); }, []));
  const exportReports = async () => {
    try {
      const file = new File(Paths.cache, `scan-reports-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`);
      if (file.exists) file.delete();
      file.create();
      file.write(JSON.stringify(reportFile(await listScanReports(), process.env.EXPO_PUBLIC_BUILD ?? "dev")));
      await Sharing.shareAsync(file.uri, { mimeType: "application/json", dialogTitle: "Share scan reports" });
      setReportMsg("Shared. Upload the file in the chat and the misses become fixes and tests.");
    } catch (e) {
      setReportMsg(`Export failed: ${(e as Error).message}`);
    }
  };
  const clearReports = () => {
    Alert.alert("Clear scan reports?", "Do this after you've sent them in, so the next file only has new misses.", [
      { text: "Cancel", style: "cancel" },
      { text: "Clear", style: "destructive", onPress: async () => { await clearScanReports(); setReports(0); setReportMsg("Cleared."); } },
    ]);
  };

  const { setLook } = useLook();
  const [backupMsg, setBackupMsg] = useState("");
  const backUp = async () => {
    try {
      const b = await makeBackup();
      const file = new File(Paths.cache, `card-scanner-backup-${b.made.slice(0, 10)}.json`);
      if (file.exists) file.delete();
      file.create();
      file.write(JSON.stringify(b));
      await Sharing.shareAsync(file.uri, { mimeType: "application/json", dialogTitle: "Save backup" });
      setBackupMsg(`Backup made: ${readBackup(b).summary}.`);
    } catch (e) {
      setBackupMsg(`Backup failed: ${(e as Error).message}`);
    }
  };
  const restore = async () => {
    try {
      const pick = await DocumentPicker.getDocumentAsync({ type: ["application/json", "text/plain", "application/octet-stream"], copyToCacheDirectory: true });
      if (pick.canceled || !pick.assets?.[0]) return;
      const { backup, summary } = readBackup(JSON.parse(await new File(pick.assets[0].uri).text()));
      Alert.alert("Replace your collection?", `This backup has ${summary}. Your current collection, binders and want list will be replaced.`, [
        { text: "Cancel", style: "cancel" },
        {
          text: "Restore",
          style: "destructive",
          onPress: async () => {
            try {
              await restoreBackup(backup);
              setGames(await enabledGames());
              setBackupMsg(`Restored ${summary}.`);
              const look = backup.meta.theme as ThemeName | undefined;
              if (look && THEME_ORDER.includes(look)) setLook(look);
            } catch (e) {
              setBackupMsg(`Restore failed: ${(e as Error).message}`);
            }
          },
        },
      ]);
    } catch (e) {
      setBackupMsg((e as Error).message);
    }
  };

  const toggle = async (g: GameKey) => {
    const next = games.includes(g) ? games.filter((x) => x !== g) : [...games, g];
    setGames(next);
    await setEnabledGames(next);
  };

  return (
    <ScrollView style={{ backgroundColor: C.bg }} contentContainerStyle={s.page}>
      <Text style={s.h}>Look</Text>
      <LookPicker />

      <Text style={[s.h, { marginTop: 16 }]}>Games</Text>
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

      <Text style={[s.h, { marginTop: 20 }]}>Pause between cards</Text>
      <Text style={s.dim}>After adding a card, the scanner waits this long before reading the next one, so you can swap cards.</Text>
      <View style={s.row}>
        {SCAN_PAUSES.map((v) => (
          <Pressable key={v} onPress={() => { setPause(v); saveScanPause(v).catch(() => {}); }}
            style={[s.chip, pause === v && s.chipOn]} accessibilityLabel={`Pause ${v} seconds`}>
            <Text style={s.chipText}>{v} s</Text>
          </Pressable>
        ))}
      </View>

      <Text style={[s.h, { marginTop: 20 }]}>Selling</Text>
      <Text style={s.dim}>Cards worth at least this much go in "To list"; the rest are bulk.</Text>
      <View style={s.row}>
        {SELL_THRESHOLDS.map((v) => (
          <Pressable key={v} onPress={() => { setSellAt(v); saveSellThreshold(v).catch(() => {}); }}
            style={[s.chip, sellAt === v && s.chipOn]} accessibilityLabel={`List cards from $${v}`}>
            <Text style={s.chipText}>${v < 1 ? v.toFixed(2) : v}</Text>
          </Pressable>
        ))}
      </View>

      <Text style={[s.h, { marginTop: 20 }]}>Backup</Text>
      <Text style={s.dim}>
        Saves your collection, binders, want list, what you paid, scan history and settings to one file. Pick Google
        Drive in the share sheet to keep it off your phone.
      </Text>
      <View style={s.row}>
        <Pressable onPress={backUp} style={[s.chip, s.chipOn]} accessibilityLabel="Back up">
          <Text style={s.chipText}>Back up</Text>
        </Pressable>
        <Pressable onPress={restore} style={s.chip} accessibilityLabel="Restore from a backup">
          <Text style={s.chipText}>Restore…</Text>
        </Pressable>
      </View>
      {!!backupMsg && <Text style={[s.dim, { marginTop: 6 }]}>{backupMsg}</Text>}

      <Text style={[s.h, { marginTop: 20 }]}>Scan reports</Text>
      <Text style={s.dim}>
        Each time you fix, remove or pick a scanned card, or change a pocket on a binder page, the app saves the text it
        read and where it was on screen. {reports} saved so far.
      </Text>
      <View style={s.row}>
        <Pressable onPress={exportReports} disabled={!reports} style={[s.chip, s.chipOn, !reports && { opacity: 0.5 }]} accessibilityLabel="Export scan reports">
          <Text style={s.chipText}>Export scan reports</Text>
        </Pressable>
        <Pressable onPress={clearReports} disabled={!reports} style={[s.chip, !reports && { opacity: 0.5 }]} accessibilityLabel="Clear scan reports">
          <Text style={s.chipText}>Clear</Text>
        </Pressable>
      </View>
      {!!reportMsg && <Text style={[s.dim, { marginTop: 6 }]}>{reportMsg}</Text>}

      <Text style={[s.dim, { marginTop: 24 }]}>
        With Pokémon JP on, the scanner reads Japanese card names (names from TCGdex, matched to TCGplayer's English
        listings). Cards in other languages are found by the set code and collector number printed at the bottom.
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

function LookPicker() {
  const { name, setLook } = useLook();
  return (
    <View style={s.looks}>
      {THEME_ORDER.map((key: ThemeName) => {
        const look = LOOKS[key];
        const p = look.palette;
        const on = key === name;
        const frame = (look.frame.length > 1 ? look.frame : [look.frame[0], look.frame[0]]) as [string, string, ...string[]];
        return (
          <Pressable
            key={key}
            onPress={() => !on && setLook(key)}
            style={[s.look, { backgroundColor: p.bg, borderRadius: Math.min(look.radius, 16), borderColor: on ? C.accent : C.line }, on && { borderWidth: 2 }]}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={`${look.label} look`}
          >
            <LinearGradient colors={frame} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[s.lookStripe, { borderRadius: Math.min(look.pill, 6) }]} />
            <View style={{ flexDirection: "row", gap: 5 }}>
              {[p.accent, p.accent2, p.card, p.text].map((c, i) => (
                <View key={i} style={[s.dot, { backgroundColor: c, borderRadius: look.pill < 10 ? 2 : 6 }]} />
              ))}
            </View>
            <Text style={{ color: p.text, fontSize: 15, ...(look.display ? { fontFamily: look.display } : { fontWeight: "700" }) }}>{look.label}</Text>
            <Text style={{ color: p.dim, fontSize: 11 }} numberOfLines={2}>{look.blurb}</Text>
            {on && <Text style={{ color: p.accent, fontSize: 11, fontWeight: "700" }}>In use</Text>}
          </Pressable>
        );
      })}
    </View>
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

const s = themed(() => StyleSheet.create({
  setting: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.card, padding: 12, borderRadius: Math.min(L.radius, 16) },
  switch: { width: 44, height: 26, borderRadius: 13, backgroundColor: C.line, padding: 3, justifyContent: "center" },
  switchOn: { backgroundColor: C.accent },
  knob: { width: 20, height: 20, borderRadius: 10, backgroundColor: "white" },
  page: { padding: 16, gap: 8 },
  h: { color: C.text, fontSize: 18, ...display() },
  dim: { color: C.dim },
  row: { flexDirection: "row", gap: 8, marginVertical: 8, flexWrap: "wrap" },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: Math.min(L.pill, 18), borderWidth: 1, borderColor: C.line },
  chipOn: { backgroundColor: C.accentSoft, borderColor: C.accent },
  chipText: { color: C.text },
  btn: { backgroundColor: C.accent, padding: 14, borderRadius: L.pill, alignItems: "center", marginTop: 8 },
  btnText: { color: C.onAccent, fontWeight: "600" },
  box: { backgroundColor: C.card, padding: 12, borderRadius: Math.min(L.radius, 16), marginTop: 16, gap: 4 },
  linkBtn: { paddingVertical: 10 },
  link: { color: C.accent },
  looks: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginVertical: 8 },
  look: { width: "47%", flexGrow: 1, padding: 12, gap: 6, borderWidth: 1 },
  lookStripe: { height: 6 },
  dot: { width: 12, height: 12 },
}));

import { useFocusEffect } from "expo-router";
import { CardImage } from "../components/CardImage";
import { useCallback, useMemo, useState } from "react";
import { FlatList, Linking, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { money, priceOf, tcgplayerUrl } from "../lib/cards";
import {
  collectionValueHistory, getPrices, listCollection, listWants, removeCollectionItem, updateCollectionItem, updateWant,
  type CardRecord, type CollectionItem, type PriceData, type WantItem,
} from "../lib/db";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { collectionCsv } from "../lib/csv";
import { GAME_LABELS } from "../lib/sync";
import { C } from "../lib/theme";

type Row = CollectionItem & CardRecord;

type Tab = "owned" | "wants";

export default function Collection() {
  const [tab, setTab] = useState<Tab>("owned");
  const [rows, setRows] = useState<Row[]>([]);
  const [wants, setWants] = useState<(WantItem & CardRecord)[]>([]);
  const [history, setHistory] = useState<{ day: string; value: number }[]>([]);
  const [prices, setPrices] = useState<Map<number, PriceData>>(new Map());
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    const [r, w, h] = await Promise.all([listCollection(), listWants(), collectionValueHistory()]);
    setRows(r);
    setWants(w);
    setHistory(h);
    setPrices(await getPrices([...new Set([...r.map((x) => x.pid), ...w.map((x) => x.pid)])]));
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? rows.filter((r) => r.name.toLowerCase().includes(q) || r.setName?.toLowerCase().includes(q)) : rows;
  }, [rows, query]);

  const value = (r: Row) => (priceOf(prices.get(r.pid), r.finish) ?? 0) * r.qty;
  const total = shown.reduce((s, r) => s + value(r), 0);
  const count = shown.reduce((s, r) => s + r.qty, 0);

  const patch = async (r: Row, p: Parameters<typeof updateCollectionItem>[1]) => {
    await updateCollectionItem(r.id, p);
    load();
  };

  const exportCsv = async () => {
    const file = new File(Paths.cache, `card-collection-${new Date().toISOString().slice(0, 10)}.csv`);
    if (file.exists) file.delete();
    file.create();
    await file.write(collectionCsv(rows, prices));
    await Sharing.shareAsync(file.uri, { mimeType: "text/csv", dialogTitle: "Export collection", UTI: "public.comma-separated-values-text" });
  };

  const shownWants = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? wants.filter((r) => r.name.toLowerCase().includes(q) || r.setName?.toLowerCase().includes(q)) : wants;
  }, [wants, query]);
  const wantTotal = shownWants.reduce((sum, w) => sum + (priceOf(prices.get(w.pid), w.finish) ?? 0) * w.qty, 0);

  return (
    <View style={s.page}>
      <View style={s.tabs}>
        {([["owned", `Collection (${rows.reduce((n, r) => n + r.qty, 0)})`], ["wants", `Want list (${wants.length})`]] as [Tab, string][]).map(([k, label]) => (
          <Pressable key={k} onPress={() => setTab(k)} style={[s.tab, tab === k && s.tabOn]}>
            <Text style={[s.tabText, tab === k && { color: C.text, fontWeight: "700" }]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {tab === "owned" ? (
        <View style={s.summary}>
          <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" }}>
            <Text style={s.big}>{money(total)}</Text>
            <Text style={s.dim}>{count} cards</Text>
          </View>
          {!query && <ValueChart points={history} />}
          {rows.length > 0 && (
            <Pressable onPress={() => exportCsv().catch(() => {})} hitSlop={8} style={{ alignSelf: "flex-start", marginTop: 6 }}>
              <Text style={{ color: C.accent, fontWeight: "600" }}>Export CSV</Text>
            </Pressable>
          )}
        </View>
      ) : (
        <View style={s.summary}>
          <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" }}>
            <Text style={s.big}>{money(wantTotal)}</Text>
            <Text style={s.dim}>to buy everything on your list</Text>
          </View>
        </View>
      )}
      <TextInput placeholder={tab === "owned" ? "Search your collection" : "Search your want list"} placeholderTextColor={C.dim} value={query} onChangeText={setQuery} style={s.input} />
      {tab === "wants" ? (
        <FlatList
          data={shownWants}
          keyExtractor={(w) => String(w.pid)}
          ListEmptyComponent={<Text style={[s.dim, { padding: 24, textAlign: "center" }]}>Add cards from Browse with "Add to want list".</Text>}
          renderItem={({ item: w }) => (
            <View style={s.row}>
              <Pressable onPress={() => Linking.openURL(tcgplayerUrl(w.pid))}>
                <CardImage card={w} width={48} />
              </Pressable>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={s.name} numberOfLines={1}>{w.name}</Text>
                <Text style={s.dim} numberOfLines={1}>{GAME_LABELS[w.game]} · {w.setName} · {w.number}</Text>
                <Text style={s.dim}>{w.finish}</Text>
              </View>
              <View style={{ alignItems: "flex-end", gap: 6 }}>
                <Text style={s.price}>{money(priceOf(prices.get(w.pid), w.finish))}</Text>
                <View style={s.qty}>
                  <Pressable onPress={() => updateWant(w.pid, w.qty - 1).then(load)} hitSlop={6}><Text style={s.qtyBtn}>−</Text></Pressable>
                  <Text style={s.name}>{w.qty}</Text>
                  <Pressable onPress={() => updateWant(w.pid, w.qty + 1).then(load)} hitSlop={6}><Text style={s.qtyBtn}>+</Text></Pressable>
                </View>
              </View>
            </View>
          )}
        />
      ) : (
      <FlatList
        data={shown}
        keyExtractor={(r) => String(r.id)}
        ListEmptyComponent={<Text style={[s.dim, { padding: 24, textAlign: "center" }]}>Scanned cards you add will show up here.</Text>}
        renderItem={({ item: r }) => (
          <View style={s.row}>
            <Pressable onPress={() => Linking.openURL(tcgplayerUrl(r.pid))}>
              <CardImage card={r} width={48} />
            </Pressable>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.name} numberOfLines={1}>{r.name}</Text>
              <Text style={s.dim} numberOfLines={1}>{GAME_LABELS[r.game]} · {r.setName} · {r.number}</Text>
              <Text style={s.dim}>{r.finish} · {r.condition}</Text>
              <View style={s.tags}>
                <Tag on={!!r.for_trade} label="Trade" onPress={() => patch(r, { for_trade: r.for_trade ? 0 : 1 })} />
                <Tag on={!!r.for_sale} label="Sale" onPress={() => patch(r, { for_sale: r.for_sale ? 0 : 1 })} />
              </View>
            </View>
            <View style={{ alignItems: "flex-end", gap: 6 }}>
              <Text style={s.price}>{money(value(r))}</Text>
              <View style={s.qty}>
                <Pressable onPress={() => (r.qty > 1 ? patch(r, { qty: r.qty - 1 }) : removeCollectionItem(r.id).then(load))}>
                  <Text style={s.qtyBtn}>−</Text>
                </Pressable>
                <Text style={s.name}>{r.qty}</Text>
                <Pressable onPress={() => patch(r, { qty: r.qty + 1 })}>
                  <Text style={s.qtyBtn}>+</Text>
                </Pressable>
              </View>
            </View>
          </View>
        )}
      />
      )}
    </View>
  );
}

/** Collection value per day, as simple bars; needs two days of prices to show. */
function ValueChart({ points }: { points: { day: string; value: number }[] }) {
  const last = points.slice(-60);
  if (last.length < 2) {
    return <Text style={[s.dim, { marginTop: 6 }]}>A value chart appears here once there are two days of prices for your cards.</Text>;
  }
  const max = Math.max(...last.map((p) => p.value));
  const min = Math.min(...last.map((p) => p.value));
  const first = last[0].value, now = last[last.length - 1].value;
  const change = first ? (now - first) / first : 0;
  const floor = min * 0.9;
  return (
    <View style={{ marginTop: 8, gap: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "flex-end", height: 56, gap: 2 }}>
        {last.map((p) => (
          <View key={p.day} style={{ flex: 1, height: `${Math.max(4, ((p.value - floor) / Math.max(0.01, max - floor)) * 100)}%`, backgroundColor: C.accent, borderRadius: 2, opacity: 0.85 }} />
        ))}
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={s.dim}>{last[0].day.slice(5)}</Text>
        <Text style={{ color: change >= 0 ? C.good : C.bad, fontSize: 12, fontWeight: "700" }}>
          {change >= 0 ? "+" : ""}{money(now - first)} ({Math.round(change * 100)}%) since {last[0].day.slice(5)}
        </Text>
        <Text style={s.dim}>{last[last.length - 1].day.slice(5)}</Text>
      </View>
    </View>
  );
}

function Tag({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.tag, on && { backgroundColor: C.accent, borderColor: C.accent }]}>
      <Text style={{ color: C.text, fontSize: 11 }}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  summary: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10 },
  tabs: { flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingTop: 10 },
  tab: { flex: 1, paddingVertical: 9, borderRadius: 10, backgroundColor: C.card, alignItems: "center" },
  tabOn: { backgroundColor: "#2b3242", borderWidth: 1, borderColor: C.accent },
  tabText: { color: C.dim, fontSize: 13 },
  big: { color: C.text, fontSize: 26, fontWeight: "700" },
  dim: { color: C.dim, fontSize: 12 },
  input: { backgroundColor: C.card, color: C.text, borderRadius: 8, marginHorizontal: 12, marginBottom: 8, paddingHorizontal: 12, paddingVertical: 8 },
  row: { flexDirection: "row", gap: 10, paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  img: { width: 48, aspectRatio: 63 / 88, borderRadius: 4, backgroundColor: C.line },
  name: { color: C.text, fontWeight: "600" },
  price: { color: C.good, fontWeight: "600" },
  tags: { flexDirection: "row", gap: 6, marginTop: 2 },
  tag: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, borderWidth: 1, borderColor: C.line },
  qty: { flexDirection: "row", alignItems: "center", gap: 10 },
  qtyBtn: { color: C.accent, fontSize: 20, paddingHorizontal: 4 },
});

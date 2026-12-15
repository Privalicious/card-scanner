import { useFocusEffect } from "expo-router";
import { CardImage } from "../components/CardImage";
import { useCallback, useMemo, useState } from "react";
import { FlatList, Linking, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { money, priceOf, tcgplayerUrl } from "../lib/cards";
import { getPrices, listCollection, removeCollectionItem, updateCollectionItem, type CardRecord, type CollectionItem, type PriceData } from "../lib/db";
import { GAME_LABELS } from "../lib/sync";
import { C } from "../lib/theme";

type Row = CollectionItem & CardRecord;

// Basic list for now; binders, price history and CSV export come in the next step.
export default function Collection() {
  const [rows, setRows] = useState<Row[]>([]);
  const [prices, setPrices] = useState<Map<number, PriceData>>(new Map());
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    const r = await listCollection();
    setRows(r);
    setPrices(await getPrices([...new Set(r.map((x) => x.pid))]));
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

  return (
    <View style={s.page}>
      <View style={s.summary}>
        <Text style={s.big}>{money(total)}</Text>
        <Text style={s.dim}>{count} cards</Text>
      </View>
      <TextInput placeholder="Search your collection" placeholderTextColor={C.dim} value={query} onChangeText={setQuery} style={s.input} />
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
  summary: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", padding: 16 },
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

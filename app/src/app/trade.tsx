import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import * as Haptics from "expo-haptics";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FlatList, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { CardImage } from "../components/CardImage";
import { finishesFor, money, pickFinish } from "../lib/cards";
import {
  addToCollection, getCard, getDb, getMeta, getPrices, listCollection, recordOwnedPrices, searchByName, setMeta,
  type CardRecord, type CollectionItem, type PriceData,
} from "../lib/db";
import { enabledGames, GAME_LABELS } from "../lib/sync";
import { C, display, L, label, themed } from "../lib/theme";
import { tradeTotals, type TradeItem, type TradeSide } from "../lib/trade";

type Basis = "market" | "low";
interface Trade { give: TradeItem[]; get: TradeItem[]; basis: Basis }
const EMPTY: Trade = { give: [], get: [], basis: "market" };

/**
 * Trade calculator: cards you give on one side, cards you get on the other,
 * with the value difference. Completing a trade moves the cards in and out of
 * your collection. The trade in progress is kept if you leave the app.
 */
export default function TradeScreen() {
  const [trade, setTrade] = useState<Trade>(EMPTY);
  const [cards, setCards] = useState<Map<number, CardRecord>>(new Map());
  const [prices, setPrices] = useState<Map<number, PriceData>>(new Map());
  const [adding, setAdding] = useState<TradeSide | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const hydrate = useCallback(async (t: Trade) => {
    const pids = [...new Set([...t.give, ...t.get].map((i) => i.pid))];
    const recs = await Promise.all(pids.map((p) => getCard(p)));
    setCards(new Map(recs.filter((r): r is CardRecord => !!r).map((r) => [r.pid, r])));
    setPrices(await getPrices(pids));
  }, []);

  useFocusEffect(useCallback(() => {
    getMeta("trade").then((v) => {
      const t = v ? { ...EMPTY, ...(JSON.parse(v) as Trade) } : EMPTY;
      setTrade(t);
      hydrate(t);
    });
  }, [hydrate]));

  const save = (t: Trade) => {
    setTrade(t);
    setConfirm(false);
    setMeta("trade", JSON.stringify(t)).catch(() => {});
  };

  const addItem = async (side: TradeSide, card: CardRecord, from?: CollectionItem) => {
    const p = (await getPrices([card.pid])).get(card.pid);
    const item: TradeItem = {
      key: `${Date.now()}-${Math.random()}`, pid: card.pid, finish: from?.finish ?? pickFinish(p, false),
      condition: from?.condition ?? "NM", qty: 1, fromRow: from?.id,
    };
    setCards((m) => new Map(m).set(card.pid, card));
    if (p) setPrices((m) => new Map(m).set(card.pid, p));
    // The same card again just raises the count
    const list = trade[side];
    const same = list.find((x) => x.pid === item.pid && x.finish === item.finish && x.fromRow === item.fromRow);
    save({ ...trade, [side]: same ? list.map((x) => (x === same ? { ...x, qty: x.qty + 1 } : x)) : [...list, item] });
    setDone(null);
  };

  const change = (side: TradeSide, key: string, patch: Partial<TradeItem> | null) => {
    const list = trade[side];
    save({ ...trade, [side]: patch === null ? list.filter((x) => x.key !== key) : list.map((x) => (x.key === key ? { ...x, ...patch } : x)) });
  };

  const totals = useMemo(() => tradeTotals(trade, prices, trade.basis), [trade, prices]);

  const complete = async () => {
    if (!confirm) return setConfirm(true);
    const db = await getDb();
    // Cards you give leave your collection (from the stack you picked them from)
    for (const it of trade.give) {
      if (it.fromRow == null) continue;
      const row = await db.getFirstAsync<{ qty: number }>("SELECT qty FROM collection WHERE id = ?", it.fromRow);
      if (!row) continue;
      if (row.qty > it.qty) await db.runAsync("UPDATE collection SET qty = qty - ? WHERE id = ?", it.qty, it.fromRow);
      else await db.runAsync("DELETE FROM collection WHERE id = ?", it.fromRow);
    }
    // Cards you get join it
    await addToCollection(trade.get.map((it) => ({
      pid: it.pid, game: cards.get(it.pid)?.game ?? "mtg", finish: it.finish, condition: it.condition, qty: it.qty, binder: null,
    })));
    recordOwnedPrices().catch(() => {});
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const n = (l: TradeItem[]) => l.reduce((s, x) => s + x.qty, 0);
    setDone(`Trade done: ${n(trade.give)} cards out, ${n(trade.get)} cards in. Your collection is updated.`);
    save({ ...EMPTY, basis: trade.basis });
  };

  const diff = totals.get - totals.give;
  const even = Math.abs(diff) < 0.005;
  const pct = Math.max(totals.give, totals.get) ? Math.abs(diff) / Math.max(totals.give, totals.get) : 0;

  return (
    <View style={s.page}>
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
        <View style={s.summary}>
          <View style={s.totals}>
            <View style={{ flex: 1 }}>
              <Text style={s.dim}>You give</Text>
              <Text style={s.total}>{money(totals.give)}</Text>
            </View>
            <MaterialCommunityIcons name="swap-horizontal-bold" size={26} color={C.dim} />
            <View style={{ flex: 1, alignItems: "flex-end" }}>
              <Text style={s.dim}>You get</Text>
              <Text style={s.total}>{money(totals.get)}</Text>
            </View>
          </View>
          {totals.give + totals.get > 0 && (
            <Text style={[s.verdict, { color: even ? C.text : diff > 0 ? C.good : C.warn }]}>
              {even ? "Even trade" : diff > 0
                ? `You come out ${money(diff)} ahead (${Math.round(pct * 100)}%)`
                : `You give ${money(-diff)} more than you get (${Math.round(pct * 100)}%)`}
            </Text>
          )}
          <View style={s.basis}>
            {(["market", "low"] as Basis[]).map((b) => (
              <Pressable key={b} onPress={() => save({ ...trade, basis: b })} style={[s.seg, trade.basis === b && s.segOn]}>
                <Text style={s.segText}>{b === "market" ? "Market price" : "Lowest listing"}</Text>
              </Pressable>
            ))}
          </View>
          {totals.missing > 0 && <Text style={s.dim}>{totals.missing} card{totals.missing === 1 ? " has" : "s have"} no price and count as $0.</Text>}
        </View>

        {done && <Text style={[s.done]}>{done}</Text>}

        {(["give", "get"] as TradeSide[]).map((side) => (
          <View key={side} style={s.side}>
            <View style={s.sideHead}>
              <Text style={s.h}>{side === "give" ? "You give" : "You get"}</Text>
              <Pressable onPress={() => setAdding(side)} style={s.addBtn} accessibilityLabel={side === "give" ? "Add a card you give" : "Add a card you get"}>
                <MaterialCommunityIcons name="plus" size={18} color="white" />
                <Text style={s.btnText}>Add card</Text>
              </Pressable>
            </View>
            {trade[side].length === 0 && (
              <Text style={[s.dim, { paddingVertical: 10 }]}>
                {side === "give" ? "Pick from your collection; cards marked Trade come first." : "Search any card."}
              </Text>
            )}
            {trade[side].map((it) => {
              const c = cards.get(it.pid);
              if (!c) return null;
              const each = totals.each.get(it.key) ?? null;
              return (
                <View key={it.key} style={s.row}>
                  <CardImage card={c} width={40} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={s.name} numberOfLines={1}>{c.name}</Text>
                    <Text style={s.dim} numberOfLines={1}>{c.setName} · {c.number}</Text>
                    <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                      {finishesFor(prices.get(it.pid)).map((f) => (
                        <Pressable key={f} disabled={it.fromRow != null} onPress={() => change(side, it.key, { finish: f })}
                          style={[s.mini, it.finish === f && s.miniOn, it.fromRow != null && it.finish !== f && { display: "none" }]}>
                          <Text style={{ color: C.text, fontSize: 11 }}>{f}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                  <View style={{ alignItems: "flex-end", gap: 4 }}>
                    <Text style={s.price}>{money(each == null ? null : each * it.qty)}</Text>
                    <View style={s.qty}>
                      <Pressable onPress={() => change(side, it.key, it.qty > 1 ? { qty: it.qty - 1 } : null)} hitSlop={6}>
                        <Text style={s.qtyBtn}>{it.qty > 1 ? "−" : "×"}</Text>
                      </Pressable>
                      <Text style={s.name}>{it.qty}</Text>
                      <Pressable onPress={() => change(side, it.key, { qty: it.qty + 1 })} hitSlop={6}>
                        <Text style={s.qtyBtn}>+</Text>
                      </Pressable>
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        ))}

        {trade.give.length + trade.get.length > 0 && (
          <View style={{ paddingHorizontal: 12, gap: 8, marginTop: 8 }}>
            <Pressable onPress={complete} style={[s.btn, confirm && { backgroundColor: C.good }]}>
              <Text style={s.btnText}>{confirm ? "Tap again: update my collection" : "Complete trade"}</Text>
            </Pressable>
            <Text style={[s.dim, { textAlign: "center" }]}>
              Completing takes the cards you give out of your collection and adds the cards you get.
            </Text>
            <Pressable onPress={() => save({ ...EMPTY, basis: trade.basis })} style={{ alignItems: "center", padding: 8 }}>
              <Text style={s.link}>Clear trade</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
      {adding && <AddSheet side={adding} onPick={(c, from) => addItem(adding, c, from)} onClose={() => setAdding(null)} />}
    </View>
  );
}

/** Search for a card to add: your collection for what you give, every card for what you get. */
function AddSheet({ side, onPick, onClose }: { side: TradeSide; onPick: (c: CardRecord, from?: CollectionItem) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [mine, setMine] = useState<(CollectionItem & CardRecord)[]>([]);
  const [found, setFound] = useState<CardRecord[]>([]);
  const [picked, setPicked] = useState(0);

  useEffect(() => {
    if (side === "give") listCollection().then((r) => setMine([...r].sort((a, b) => b.for_trade - a.for_trade)));
  }, [side]);
  useEffect(() => {
    if (side !== "get") return;
    const term = q.trim().toLowerCase();
    if (term.length < 2) return setFound([]);
    let live = true;
    const t = setTimeout(async () => {
      const res = await searchByName(await enabledGames(), term, 60);
      if (live) setFound(res);
    }, 200);
    return () => { live = false; clearTimeout(t); };
  }, [q, side]);

  const term = q.trim().toLowerCase();
  const list: (CardRecord & Partial<CollectionItem>)[] = side === "give"
    ? mine.filter((r) => !term || r.name.toLowerCase().includes(term) || r.setName?.toLowerCase().includes(term))
    : found;

  return (
    <Modal animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <View style={s.backdrop}>
        <View style={s.sheet}>
          <View style={s.sideHead}>
            <Text style={s.h}>{side === "give" ? "Add a card you give" : "Add a card you get"}</Text>
            <Pressable onPress={onClose} hitSlop={10}><Text style={s.link}>Done</Text></Pressable>
          </View>
          <TextInput value={q} onChangeText={setQ} autoFocus={side === "get"} placeholder={side === "give" ? "Search your collection" : "Search by card name"}
            placeholderTextColor={C.dim} style={s.input} />
          {picked > 0 && <Text style={{ color: C.good }}>Added {picked}. Tap more, or Done.</Text>}
          <FlatList
            data={list}
            keyExtractor={(c, i) => `${c.id ?? c.pid}-${i}`}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={<Text style={[s.dim, { padding: 16, textAlign: "center" }]}>
              {side === "give" ? "No cards in your collection yet." : term.length < 2 ? "Type at least 2 letters." : "No cards found."}
            </Text>}
            renderItem={({ item }) => (
              <Pressable onPress={() => { onPick(item, side === "give" ? (item as CollectionItem) : undefined); setPicked((n) => n + 1); }}
                style={({ pressed }) => [s.row, pressed && { backgroundColor: C.line }]}>
                <CardImage card={item} width={36} />
                <View style={{ flex: 1 }}>
                  <Text style={s.name} numberOfLines={1}>{item.name}</Text>
                  <Text style={s.dim} numberOfLines={1}>
                    {GAME_LABELS[item.game]} · {item.setName} · {item.number}
                    {side === "give" ? ` · ${item.finish} · ${item.condition} · have ${item.qty}` : ""}
                  </Text>
                </View>
                {side === "give" && item.for_trade ? <Text style={s.tradeTag}>Trade</Text> : null}
              </Pressable>
            )}
          />
        </View>
      </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = themed(() => StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  summary: { margin: 12, padding: 14, borderRadius: Math.min(L.radius, 16), backgroundColor: C.card, gap: 8 },
  totals: { flexDirection: "row", alignItems: "center", gap: 8 },
  total: { color: C.text, fontSize: 24, ...display() },
  verdict: { fontWeight: "700", fontSize: 15 },
  basis: { flexDirection: "row", backgroundColor: C.bg, borderRadius: 10, padding: 3 },
  seg: { flex: 1, paddingVertical: 7, borderRadius: 8, alignItems: "center" },
  segOn: { backgroundColor: C.raised },
  segText: { color: C.text, fontSize: 13 },
  done: { color: C.good, marginHorizontal: 16, marginBottom: 4 },
  side: { marginHorizontal: 12, marginTop: 10 },
  sideHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 6 },
  h: { color: C.text, fontSize: 17, ...display() },
  addBtn: { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: C.accent, paddingHorizontal: 12, paddingVertical: 7, borderRadius: L.pill },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  name: { color: C.text, fontWeight: "600" },
  dim: { color: C.dim, fontSize: 12 },
  price: { color: C.good, ...display() },
  link: { color: C.accent, fontWeight: "600" },
  mini: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: Math.min(L.pill, 18), borderWidth: 1, borderColor: C.line },
  miniOn: { backgroundColor: C.accentSoft, borderColor: C.accent },
  qty: { flexDirection: "row", alignItems: "center", gap: 10 },
  qtyBtn: { color: C.accent, fontSize: 20, paddingHorizontal: 4 },
  btn: { backgroundColor: C.accent, padding: 14, borderRadius: L.pill, alignItems: "center" },
  btnText: { color: C.onAccent, fontWeight: "600" },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  sheet: { backgroundColor: C.sheet, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, gap: 8, height: "85%" },
  input: { backgroundColor: C.card, color: C.text, borderRadius: 10, paddingHorizontal: 12, height: 44 },
  tradeTag: { color: C.onAccent, backgroundColor: C.accent, fontSize: 11, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8, overflow: "hidden" },
}));

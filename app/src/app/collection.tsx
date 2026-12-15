import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useFocusEffect } from "expo-router";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { useCallback, useMemo, useState } from "react";
import { FlatList, KeyboardAvoidingView, Modal, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { encodeShare, SHARE_MAX, type ShareCard, type ShareList } from "../lib/share";
import { BinderPicker } from "../components/BinderPicker";
import { CardDetail } from "../components/CardDetail";
import { CardImage } from "../components/CardImage";
import { money, priceOf } from "../lib/cards";
import { collectionCsv } from "../lib/csv";
import {
  collectionValueHistory, deleteBinder, getMoves, getPrices, listBinders, listCollection, listWants, moveToBinder,
  removeCollectionItem, renameBinder, updateCollectionItem, updateWant,
  type Binder, type CardRecord, type CollectionItem, type PriceData, type WantItem,
} from "../lib/db";
import { GAME_LABELS } from "../lib/sync";
import { parsePrice, profitOf } from "../lib/profit";
import { FoilCard } from "../components/Themed";
import { C, display, L, label, themed } from "../lib/theme";

type Row = CollectionItem & CardRecord;
type Tab = "owned" | "wants";
/** Which binder the list shows: all cards, cards in no binder, or one binder by name */
type Shelf = { kind: "all" } | { kind: "none" } | { kind: "binder"; name: string };

export default function Collection() {
  const [tab, setTab] = useState<Tab>("owned");
  const [rows, setRows] = useState<Row[]>([]);
  const [wants, setWants] = useState<(WantItem & CardRecord)[]>([]);
  const [binders, setBinders] = useState<Binder[]>([]);
  const [shelf, setShelf] = useState<Shelf>({ kind: "all" });
  const [history, setHistory] = useState<{ day: string; value: number }[]>([]);
  const [prices, setPrices] = useState<Map<number, PriceData>>(new Map());
  const [moves, setMoves] = useState<Map<number, Record<string, number>>>(new Map());
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<{ cards: CardRecord[]; index: number } | null>(null);
  const [moving, setMoving] = useState<Row | null>(null);
  const [managing, setManaging] = useState<string | null>(null);
  const [newBinder, setNewBinder] = useState(false);
  const [paying, setPaying] = useState<Row | null>(null);
  const [sharing, setSharing] = useState<ShareList | null>(null);

  const load = useCallback(async () => {
    const [r, w, h, b] = await Promise.all([listCollection(), listWants(), collectionValueHistory(), listBinders()]);
    setRows(r);
    setWants(w);
    setHistory(h);
    setBinders(b);
    const pids = [...new Set([...r.map((x) => x.pid), ...w.map((x) => x.pid)])];
    const [p, m] = await Promise.all([getPrices(pids), getMoves(r.map((x) => x.pid))]);
    setPrices(p);
    setMoves(m);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const inShelf = useCallback((r: Row) =>
    shelf.kind === "all" || (shelf.kind === "none" ? !r.binder : r.binder === shelf.name), [shelf]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => inShelf(r) && (!q || r.name.toLowerCase().includes(q) || r.setName?.toLowerCase().includes(q)));
  }, [rows, query, inShelf]);

  const value = (r: Row) => (priceOf(prices.get(r.pid), r.finish) ?? 0) * r.qty;
  const total = shown.reduce((sum, r) => sum + value(r), 0);
  const count = shown.reduce((sum, r) => sum + r.qty, 0);
  const profit = profitOf(shown, (r) => priceOf(prices.get(r.pid), r.finish));
  const allCount = rows.reduce((n, r) => n + r.qty, 0);
  const looseCount = rows.filter((r) => !r.binder).reduce((n, r) => n + r.qty, 0);

  // Your cards that moved most in price over the last week
  const movers = useMemo(() => {
    const seen = new Set<string>();
    const out: { row: Row; change: number; price: number }[] = [];
    for (const r of rows) {
      const k = `${r.pid}|${r.finish}`;
      if (seen.has(k)) continue;
      seen.add(k);
      const prev = moves.get(r.pid)?.[r.finish];
      const now = priceOf(prices.get(r.pid), r.finish);
      if (prev && now != null) out.push({ row: r, change: (now - prev) / prev, price: now });
    }
    return out.sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, 8);
  }, [rows, moves, prices]);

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

  const shelfLabel = shelf.kind === "all" ? "your collection" : shelf.kind === "none" ? "cards in no binder" : shelf.name;

  const shareTrade = () => {
    const cards: ShareCard[] = rows.filter((r) => r.for_trade || r.for_sale).map((r) => ({
      pid: r.pid, game: r.game, name: r.name, setName: r.setName ?? "", number: r.number ?? "", finish: r.finish, condition: r.condition,
      qty: r.qty, price: priceOf(prices.get(r.pid), r.finish) ?? null, scry: r.scry ?? null, trade: !!r.for_trade, sale: !!r.for_sale,
    }));
    setSharing({ kind: "trade", title: "Trade list", made: new Date().toISOString().slice(0, 10), cards });
  };
  const shareWants = () => {
    const cards: ShareCard[] = wants.map((w) => ({
      pid: w.pid, game: w.game, name: w.name, setName: w.setName ?? "", number: w.number ?? "", finish: w.finish, condition: "NM",
      qty: w.qty, price: priceOf(prices.get(w.pid), w.finish) ?? null, scry: w.scry ?? null,
    }));
    setSharing({ kind: "want", title: "Want list", made: new Date().toISOString().slice(0, 10), cards });
  };

  const header = (
    <View>
      <View style={s.tabs}>
        {([["owned", `Collection (${allCount})`], ["wants", `Want list (${wants.length})`]] as [Tab, string][]).map(([k, label]) => (
          <Pressable key={k} onPress={() => setTab(k)} style={[s.tab, tab === k && s.tabOn]}>
            <Text style={[s.tabText, tab === k && { color: C.text, fontWeight: "700" }]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {tab === "owned" ? (
        <>
          <FoilCard style={s.heroRing}>
            <Text style={label()}>Value of {shelfLabel}</Text>
            <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" }}>
              <Text style={s.big}>{money(total)}</Text>
              <Text style={s.dim}>{count} card{count === 1 ? "" : "s"}</Text>
            </View>
            {profit.copies > 0 && (
              <Text style={[s.dim, { marginTop: 2 }]}>
                Paid {money(profit.paid)} for {profit.copies} card{profit.copies === 1 ? "" : "s"} ·{" "}
                <Text style={{ color: profit.gain >= 0 ? C.good : C.bad, fontWeight: "700" }}>
                  {profit.gain >= 0 ? "▲ +" : "▼ −"}{money(Math.abs(profit.gain))} {profit.gain >= 0 ? "profit" : "loss"}
                </Text>
              </Text>
            )}
            {shelf.kind === "all" && !query && <DayChange points={history} />}
            {shelf.kind === "all" && !query && <ValueChart points={history} />}
          </FoilCard>

          {shelf.kind === "all" && !query && movers.length > 0 && (
            <View style={{ marginBottom: 6 }}>
              <Text style={s.section}>Your biggest price moves this week</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingHorizontal: 12 }}>
                {movers.map((m) => (
                  <Pressable key={`${m.row.pid}|${m.row.finish}`} onPress={() => setOpen({ cards: movers.map((x) => x.row), index: movers.indexOf(m) })} style={s.mover}>
                    <CardImage card={m.row} width={64} />
                    <Text style={s.moverName} numberOfLines={1}>{m.row.name}</Text>
                    <Text style={s.price}>{money(m.price)}</Text>
                    <Text style={{ color: m.change >= 0 ? C.good : C.bad, fontSize: 12, fontWeight: "700" }}>
                      {m.change >= 0 ? "▲" : "▼"} {Math.abs(Math.round(m.change * 100))}%
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          )}

          <Text style={s.section}>Binders</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.shelves} keyboardShouldPersistTaps="handled">
            <Shelf label={`All · ${allCount}`} on={shelf.kind === "all"} onPress={() => setShelf({ kind: "all" })} />
            {binders.map((b) => (
              <Shelf key={b.name} icon="folder-outline" label={`${b.name} · ${b.cards}`} on={shelf.kind === "binder" && shelf.name === b.name}
                onPress={() => setShelf({ kind: "binder", name: b.name })} onLongPress={() => setManaging(b.name)} />
            ))}
            {binders.length > 0 && <Shelf label={`No binder · ${looseCount}`} on={shelf.kind === "none"} onPress={() => setShelf({ kind: "none" })} />}
            <Shelf icon="plus" label="New binder" onPress={() => setNewBinder(true)} />
          </ScrollView>
          {shelf.kind === "binder" && (
            <Pressable onPress={() => setManaging(shelf.name)} style={{ paddingHorizontal: 16, paddingBottom: 6 }} hitSlop={6}>
              <Text style={s.link}>Rename or delete “{shelf.name}”</Text>
            </Pressable>
          )}
        </>
      ) : (
        <View style={s.hero}>
          <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" }}>
            <Text style={s.big}>{money(wantTotal)}</Text>
            <Text style={s.dim}>to buy everything on your list</Text>
          </View>
        </View>
      )}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: 12, marginBottom: 8 }}>
        <TextInput placeholder={tab === "owned" ? "Search your cards" : "Search your want list"} placeholderTextColor={C.dim}
          value={query} onChangeText={setQuery} style={s.input} />
        {(tab === "owned" ? rows.length > 0 : wants.length > 0) && (
          <Pressable onPress={tab === "owned" ? shareTrade : shareWants} hitSlop={8} style={s.iconBtn} accessibilityLabel="Share link">
            <MaterialCommunityIcons name="link-variant" size={18} color={C.accent} />
            <Text style={s.link}>Share</Text>
          </Pressable>
        )}
        {tab === "owned" && rows.length > 0 && (
          <Pressable onPress={() => exportCsv().catch(() => {})} hitSlop={8} style={s.iconBtn} accessibilityLabel="Export CSV">
            <MaterialCommunityIcons name="export-variant" size={18} color={C.accent} />
            <Text style={s.link}>CSV</Text>
          </Pressable>
        )}
      </View>
    </View>
  );

  return (
    <View style={s.page}>
      {tab === "wants" ? (
        <FlatList
          data={shownWants}
          keyExtractor={(w) => String(w.pid)}
          ListHeaderComponent={header}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={[s.dim, { padding: 24, textAlign: "center" }]}>Add cards from Browse with "Add to want list".</Text>}
          renderItem={({ item: w, index }) => (
            <View style={s.row}>
              <Pressable onPress={() => setOpen({ cards: shownWants, index })}>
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
          ListHeaderComponent={header}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <Text style={[s.dim, { padding: 24, textAlign: "center" }]}>
              {rows.length ? "No cards here yet. Move cards in with the folder button on each card." : "Scanned cards you add will show up here."}
            </Text>
          }
          renderItem={({ item: r, index }) => (
            <View style={s.row}>
              <Pressable onPress={() => setOpen({ cards: shown, index })}>
                <CardImage card={r} width={48} />
              </Pressable>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={s.name} numberOfLines={1}>{r.name}</Text>
                <Text style={s.dim} numberOfLines={1}>{GAME_LABELS[r.game]} · {r.setName} · {r.number}</Text>
                <Text style={s.dim}>{r.finish} · {r.condition}</Text>
                <View style={s.tags}>
                  <Tag on={!!r.for_trade} label="Trade" onPress={() => patch(r, { for_trade: r.for_trade ? 0 : 1 })} />
                  <Tag on={!!r.for_sale} label="Sale" onPress={() => patch(r, { for_sale: r.for_sale ? 0 : 1 })} />
                  <Tag on={r.paid != null} label={r.paid != null ? `Paid ${money(r.paid)}` : "Paid?"} onPress={() => setPaying(r)} />
                  <Pressable onPress={() => setMoving(r)} style={[s.tag, { flexDirection: "row", gap: 3, alignItems: "center", maxWidth: 140 }]} hitSlop={4}>
                    <MaterialCommunityIcons name="folder-outline" size={12} color={C.text} />
                    <Text style={{ color: C.text, fontSize: 11 }} numberOfLines={1}>{r.binder ?? "Binder"}</Text>
                  </Pressable>
                </View>
              </View>
              <View style={{ alignItems: "flex-end", gap: 6 }}>
                <Text style={s.price}>{money(value(r))}</Text>
                <View style={s.qty}>
                  <Pressable onPress={() => (r.qty > 1 ? patch(r, { qty: r.qty - 1 }) : removeCollectionItem(r.id).then(load))} hitSlop={6}>
                    <Text style={s.qtyBtn}>−</Text>
                  </Pressable>
                  <Text style={s.name}>{r.qty}</Text>
                  <Pressable onPress={() => patch(r, { qty: r.qty + 1 })} hitSlop={6}>
                    <Text style={s.qtyBtn}>+</Text>
                  </Pressable>
                </View>
              </View>
            </View>
          )}
        />
      )}

      {open && <CardDetail cards={open.cards} index={open.index} prices={prices} onClose={() => { setOpen(null); load(); }} />}
      {moving && (
        <BinderPicker
          title={`Move ${moving.qty > 1 ? `${moving.qty} × ` : ""}${moving.name} to`}
          current={moving.binder}
          onPick={async (b) => { const r = moving; setMoving(null); await moveToBinder(r.id, b); load(); }}
          onClose={() => setMoving(null)}
        />
      )}
      {newBinder && (
        <BinderPicker
          title="New binder"
          current={shelf.kind === "binder" ? shelf.name : null}
          onPick={(b) => { setNewBinder(false); if (b) setShelf({ kind: "binder", name: b }); load(); }}
          onClose={() => setNewBinder(false)}
        />
      )}
      {sharing && <ShareDialog list={sharing} onClose={() => setSharing(null)} />}
      {paying && (
        <PaidDialog
          row={paying}
          now={priceOf(prices.get(paying.pid), paying.finish)}
          onClose={() => setPaying(null)}
          onSave={async (paid) => { const r = paying; setPaying(null); await patch(r, { paid }); }}
        />
      )}
      {managing && (
        <ManageBinder
          name={managing}
          onClose={() => setManaging(null)}
          onDone={(renamed) => {
            setManaging(null);
            setShelf(renamed ? { kind: "binder", name: renamed } : { kind: "all" });
            load();
          }}
        />
      )}
    </View>
  );
}

/** Enter what you paid per copy; blank clears it. */
function PaidDialog({ row, now, onClose, onSave }: { row: Row; now: number | null | undefined; onClose: () => void; onSave: (paid: number | null) => void }) {
  const [text, setText] = useState(row.paid != null ? row.paid.toFixed(2) : "");
  const value = parsePrice(text);
  const gain = value != null && now != null ? now - value : null;
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Pressable style={s.backdrop} onPress={onClose}>
        <Pressable style={s.dialog} onPress={() => {}}>
          <Text style={s.dialogTitle}>What did you pay?</Text>
          <Text style={s.dim}>{row.name} · {row.finish} · per copy{row.qty > 1 ? ` (you have ${row.qty})` : ""}</Text>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="0.00"
            placeholderTextColor={C.dim}
            keyboardType="decimal-pad"
            style={[s.input, { flex: 0, marginHorizontal: 0 }]}
            autoFocus
            selectTextOnFocus
            accessibilityLabel="Price paid per copy"
          />
          {gain != null && (
            <Text style={{ color: gain >= 0 ? C.good : C.bad, fontWeight: "700" }}>
              Worth {money(now)} now: {gain >= 0 ? "▲ +" : "▼ −"}{money(Math.abs(gain))} each
            </Text>
          )}
          {value === undefined && <Text style={{ color: C.warn }}>Type a price like 4.50</Text>}
          <Pressable disabled={value === undefined} onPress={() => value !== undefined && onSave(value)} style={[s.btn, value === undefined && { opacity: 0.4 }]}>
            <Text style={s.btnText}>{value === null ? "Clear price paid" : "Save"}</Text>
          </Pressable>
        </Pressable>
      </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Makes a link anyone can open in a browser to see your trade/sale list or want list; no app or account needed. */
function ShareDialog({ list, onClose }: { list: ShareList; onClose: () => void }) {
  const [title, setTitle] = useState(list.title);
  const [copied, setCopied] = useState(false);
  const n = list.cards.length;
  const url = n ? encodeShare({ ...list, title: title.trim() }) : "";
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Pressable style={s.backdrop} onPress={onClose}>
        <Pressable style={s.dialog} onPress={() => {}}>
          <Text style={s.dialogTitle}>{list.kind === "want" ? "Share your want list" : "Share what's for trade or sale"}</Text>
          {n === 0 ? (
            <Text style={s.dim}>Nothing is marked yet. Tap Trade or Sale on the cards you want to offer, then share again.</Text>
          ) : (
            <>
              <Text style={s.dim}>
                {n} card{n === 1 ? "" : "s"}{n > SHARE_MAX ? ` (the first ${SHARE_MAX} go in the link)` : ""}. Anyone with the link sees this list
                in a browser, with today's prices. Nothing is uploaded: the list is inside the link, so share it again after changes.
              </Text>
              <TextInput value={title} onChangeText={setTitle} placeholder="Title" placeholderTextColor={C.dim}
                style={[s.input, { flex: 0, marginHorizontal: 0 }]} accessibilityLabel="List title" maxLength={60} />
              <View style={{ flexDirection: "row", gap: 10 }}>
                <Pressable onPress={() => Share.share({ message: url }).catch(() => {})} style={[s.btn, { flex: 1 }]}>
                  <Text style={s.btnText}>Share link</Text>
                </Pressable>
                <Pressable onPress={() => Clipboard.setStringAsync(url).then(() => setCopied(true)).catch(() => {})}
                  style={[s.btn, { flex: 1, backgroundColor: C.card, borderWidth: 1, borderColor: C.line }]}>
                  <Text style={[s.btnText, { color: C.text }]}>{copied ? "Copied ✓" : "Copy link"}</Text>
                </Pressable>
              </View>
            </>
          )}
        </Pressable>
      </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Rename or delete a binder. Deleting keeps its cards in your collection. */
function ManageBinder({ name, onClose, onDone }: { name: string; onClose: () => void; onDone: (renamed: string | null) => void }) {
  const [text, setText] = useState(name);
  const [confirm, setConfirm] = useState(false);
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Pressable style={s.backdrop} onPress={onClose}>
        <Pressable style={s.dialog} onPress={() => {}}>
          <Text style={s.dialogTitle}>Binder</Text>
          <TextInput value={text} onChangeText={setText} style={[s.input, { flex: 0, marginHorizontal: 0 }]} maxLength={40} autoFocus selectTextOnFocus />
          <Pressable onPress={async () => { await renameBinder(name, text); onDone(text.trim() || name); }} style={s.btn}>
            <Text style={s.btnText}>Save name</Text>
          </Pressable>
          <Pressable
            onPress={async () => { if (!confirm) return setConfirm(true); await deleteBinder(name); onDone(null); }}
            style={[s.btn, { backgroundColor: confirm ? C.bad : C.card }]}
          >
            <Text style={[s.btnText, { color: confirm ? "#fff" : C.text }]}>{confirm ? "Tap again to delete (cards stay in your collection)" : "Delete binder"}</Text>
          </Pressable>
        </Pressable>
      </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Change in value since the day before the latest prices. */
function DayChange({ points }: { points: { day: string; value: number }[] }) {
  if (points.length < 2) return null;
  const [a, b] = points.slice(-2);
  const diff = b.value - a.value;
  const pct = a.value ? diff / a.value : 0;
  return (
    <Text style={{ color: diff >= 0 ? C.good : C.bad, fontWeight: "700", marginTop: 2 }}>
      {diff >= 0 ? "▲ +" : "▼ −"}{money(Math.abs(diff))} ({(Math.abs(pct) * 100).toFixed(1)}%) since {a.day.slice(5)}
    </Text>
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
        {last.map((p, i) => (
          <View key={p.day} style={{ flex: 1, height: `${Math.max(4, ((p.value - floor) / Math.max(0.01, max - floor)) * 100)}%`, backgroundColor: i === last.length - 1 ? C.accent2 : C.accent, borderRadius: 2, opacity: i === last.length - 1 ? 1 : 0.55 }} />
        ))}
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={s.dim}>{last[0].day.slice(5)}</Text>
        <Text style={{ color: change >= 0 ? C.good : C.bad, fontSize: 12, fontWeight: "700" }}>
          {change >= 0 ? "+" : "−"}{money(Math.abs(now - first))} ({Math.round(change * 100)}%) over {last.length} days
        </Text>
        <Text style={s.dim}>{last[last.length - 1].day.slice(5)}</Text>
      </View>
    </View>
  );
}

function Shelf({ label, on, icon, onPress, onLongPress }: {
  label: string; on?: boolean; icon?: "folder-outline" | "plus"; onPress: () => void; onLongPress?: () => void;
}) {
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} style={[s.shelf, on && s.shelfOn]}>
      {icon && <MaterialCommunityIcons name={icon} size={15} color={C.text} />}
      <Text style={{ color: C.text, fontSize: 13 }} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

function Tag({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.tag, on && { backgroundColor: C.accent, borderColor: C.accent }]} hitSlop={4}>
      <Text style={{ color: C.text, fontSize: 11 }}>{label}</Text>
    </Pressable>
  );
}

const s = themed(() => StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  hero: { margin: 12, marginBottom: 8, padding: 14, borderRadius: Math.min(L.radius, 16), backgroundColor: C.card, gap: 2 },
  tabs: { flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingTop: 10 },
  tab: { flex: 1, paddingVertical: 9, borderRadius: Math.min(L.pill, 18), backgroundColor: C.card, alignItems: "center" },
  tabOn: { backgroundColor: C.raised, borderWidth: 1, borderColor: C.accent },
  tabText: { color: C.dim, fontSize: 13 },
  section: { ...label(), paddingHorizontal: 16, paddingVertical: 6 },
  heroRing: { margin: 12, marginBottom: 8 },
  big: { color: C.text, fontSize: 36, ...display() },
  dim: { color: C.dim, fontSize: 12 },
  link: { color: C.accent, fontWeight: "600" },
  input: { flex: 1, backgroundColor: C.card, color: C.text, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  iconBtn: { flexDirection: "row", alignItems: "center", gap: 4 },
  mover: { width: 84, gap: 2, alignItems: "flex-start" },
  moverName: { color: C.text, fontSize: 11, width: 84 },
  shelves: { gap: 8, paddingHorizontal: 12, paddingBottom: 10 },
  shelf: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 12, paddingVertical: 7, borderRadius: Math.min(L.pill, 18), borderWidth: 1, borderColor: C.line, maxWidth: 200 },
  shelfOn: { backgroundColor: C.accentSoft, borderColor: C.accent },
  row: { flexDirection: "row", gap: 10, paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  name: { color: C.text, fontWeight: "600" },
  price: { color: C.good, ...display() },
  tags: { flexDirection: "row", gap: 6, marginTop: 2 },
  tag: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: Math.min(L.pill, 18), borderWidth: 1, borderColor: C.line },
  qty: { flexDirection: "row", alignItems: "center", gap: 10 },
  qtyBtn: { color: C.accent, fontSize: 20, paddingHorizontal: 4 },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "center", padding: 24 },
  dialog: { backgroundColor: C.bg, borderRadius: Math.min(L.radius, 16), padding: 16, gap: 10 },
  dialogTitle: { color: C.text, fontSize: 18, ...display() },
  btn: { backgroundColor: C.accent, padding: 12, borderRadius: L.pill, alignItems: "center" },
  btnText: { color: C.onAccent, fontWeight: "600", textAlign: "center" },
}));

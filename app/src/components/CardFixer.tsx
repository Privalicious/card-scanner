import type { PackTag } from "../lib/opening";
import type { ScanContext } from "../lib/scanReport";
import { useEffect, useState } from "react";
import { CardImage } from "./CardImage";
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { CONDITIONS, finishesFor, money, pickFinish, priceOf, type Condition } from "../lib/cards";
import { getPrices, otherPrintings, searchByName, type CardRecord, type PriceData } from "../lib/db";
import { C, display, L, label, themed } from "../lib/theme";

export interface PendingScan {
  key: string;
  card: CardRecord;
  alternatives: CardRecord[];
  confident: boolean;
  finish: string;
  condition: Condition;
  prices?: PriceData;
  /** What the scanner read for this card, kept for a scan report if the card is corrected */
  ctx?: ScanContext | null;
  /** The pack it came from, when scanned during a pack opening */
  opened?: PackTag;
}

/** Sheet for checking a scan: pick another printing, search by name, set finish and condition. */
export function CardFixer({ scan, onClose, onChange, onRemove }: {
  scan: PendingScan;
  onClose: () => void;
  onChange: (p: PendingScan) => void;
  onRemove: () => void;
}) {
  const [draft, setDraft] = useState(scan);
  const [options, setOptions] = useState<CardRecord[]>([]);
  const [prices, setPrices] = useState<Map<number, PriceData>>(new Map());
  const [query, setQuery] = useState("");

  useEffect(() => {
    (async () => {
      const list = query.trim().length >= 3
        ? await searchByName([scan.card.game], query.trim().toLowerCase())
        : dedupe([...scan.alternatives, ...(await otherPrintings(scan.card))]);
      setOptions(list);
      setPrices(await getPrices(list.map((c) => c.pid)));
    })();
  }, [query, scan]);

  const choose = (card: CardRecord) => {
    const p = prices.get(card.pid);
    const foil = /foil|holo/i.test(draft.finish) && draft.finish !== "Normal";
    setDraft({ ...draft, card, prices: p, finish: pickFinish(p, foil), confident: true });
  };

  return (
    <Modal animationType="slide" transparent onRequestClose={onClose}>
      <View style={s.backdrop}>
        <View style={s.sheet}>
          <View style={s.head}>
            <CardImage card={draft.card} width={110} size="large" style={{ borderRadius: 6 }} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={s.name}>{draft.card.name}</Text>
              <Text style={s.dim}>{draft.card.setName} · {draft.card.number} · {draft.card.rarity}</Text>
              <Text style={s.price}>{money(priceOf(draft.prices, draft.finish))}</Text>
              <View style={s.row}>
                {finishesFor(draft.prices).map((f) => (
                  <Pressable key={f} onPress={() => setDraft({ ...draft, finish: f })} style={[s.chip, draft.finish === f && s.chipOn]}>
                    <Text style={s.chipText}>{f} {money(priceOf(draft.prices, f))}</Text>
                  </Pressable>
                ))}
              </View>
              <View style={s.row}>
                {CONDITIONS.map((c) => (
                  <Pressable key={c} onPress={() => setDraft({ ...draft, condition: c })} style={[s.chip, draft.condition === c && s.chipOn]}>
                    <Text style={s.chipText}>{c}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          </View>

          <TextInput
            placeholder="Wrong card? Search by name"
            placeholderTextColor={C.dim}
            value={query}
            onChangeText={setQuery}
            style={s.input}
          />
          <FlatList
            data={options}
            keyExtractor={(c) => String(c.pid)}
            style={{ maxHeight: 280 }}
            renderItem={({ item }) => {
              const p = prices.get(item.pid);
              return (
                <Pressable onPress={() => choose(item)} style={[s.opt, item.pid === draft.card.pid && { backgroundColor: C.line }]}>
                  <CardImage card={item} width={36} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.text} numberOfLines={1}>{item.name}</Text>
                    <Text style={s.dim} numberOfLines={1}>{item.setName} · {item.number}</Text>
                  </View>
                  <Text style={s.price}>{money(priceOf(p, pickFinish(p, false)))}</Text>
                </Pressable>
              );
            }}
          />

          <View style={s.actions}>
            <Pressable onPress={onRemove}><Text style={{ color: C.bad }}>Remove</Text></Pressable>
            <View style={{ flexDirection: "row", gap: 20 }}>
              <Pressable onPress={onClose}><Text style={s.dim}>Cancel</Text></Pressable>
              <Pressable onPress={() => onChange(draft)}><Text style={s.link}>Done</Text></Pressable>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function dedupe(cards: CardRecord[]) {
  const seen = new Set<number>();
  return cards.filter((c) => (seen.has(c.pid) ? false : (seen.add(c.pid), true)));
}

const s = themed(() => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  sheet: { backgroundColor: C.sheet, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, gap: 10 },
  head: { flexDirection: "row", gap: 12 },
  img: { width: 110, aspectRatio: 63 / 88, borderRadius: 6, backgroundColor: C.line },
  name: { color: C.text, fontSize: 17, fontWeight: "600" },
  text: { color: C.text },
  dim: { color: C.dim, fontSize: 12 },
  price: { color: C.good, ...display() },
  link: { color: C.accent, fontWeight: "600" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: Math.min(L.pill, 18), borderWidth: 1, borderColor: C.line },
  chipOn: { backgroundColor: C.accentSoft, borderColor: C.accent },
  chipText: { color: C.text, fontSize: 12 },
  input: { backgroundColor: C.card, color: C.text, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  opt: { flexDirection: "row", alignItems: "center", gap: 10, padding: 6, borderRadius: Math.min(L.radius, 16) },
  optImg: { width: 36, aspectRatio: 63 / 88, borderRadius: 3, backgroundColor: C.line },
  actions: { flexDirection: "row", justifyContent: "space-between", paddingTop: 6 },
}));

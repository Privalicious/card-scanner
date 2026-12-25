import { useState } from "react";
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from "react-native";
import { money } from "../lib/cards";
import { goalLine, openingText, type Opening, type OpeningSummary } from "../lib/opening";
import { parsePrice } from "../lib/profit";
import { C, display, L, themed } from "../lib/theme";

/** Bar under the running total while opening packs: this pack, and the race against what you paid. */
export function OpeningBar({ opening, summary, onOpen, onNext }: {
  opening: Opening;
  summary: OpeningSummary;
  onOpen: () => void;
  onNext: () => void;
}) {
  const pack = summary.packs.find((p) => p.pack === opening.pack);
  const won = summary.gain != null && summary.gain >= 0;
  return (
    <View style={s.bar}>
      <Pressable style={{ flex: 1, gap: 3 }} onPress={onOpen} accessibilityLabel="Pack opening details">
        <Text style={s.barTitle} numberOfLines={1}>
          Pack {opening.pack} · {money(pack?.total ?? 0)} · {pack?.cards ?? 0} card{pack?.cards === 1 ? "" : "s"}
        </Text>
        {opening.cost != null && (
          <View style={s.track}>
            <View style={[s.fill, { width: `${summary.progress * 100}%`, backgroundColor: won ? C.good : C.accent }]} />
          </View>
        )}
        <Text style={[s.dim, won && { color: C.good }]} numberOfLines={1}>
          {goalLine(opening, summary)}{opening.cost == null ? " · tap to set what you paid" : ""}
        </Text>
      </Pressable>
      <Pressable onPress={onNext} disabled={!pack} style={[s.btn, !pack && { opacity: 0.4 }]} accessibilityLabel="Next pack">
        <Text style={s.btnText}>Next pack</Text>
      </Pressable>
    </View>
  );
}

/** Every pack so far, what you paid, and a way to share the result or finish. */
export function OpeningSheet({ opening, summary, onCost, onEnd, onClose }: {
  opening: Opening;
  summary: OpeningSummary;
  onCost: (cost: number | null) => void;
  onEnd: () => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(opening.cost == null ? "" : String(opening.cost));
  const typed = parsePrice(text);
  const change = (t: string) => {
    setText(t);
    const v = parsePrice(t);
    if (v !== undefined) onCost(v);
  };
  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <Pressable style={s.backdrop} onPress={onClose}>
          <Pressable style={s.sheet} onPress={() => {}}>
            <Text style={s.title}>Pack opening</Text>
            <View style={s.line}>
              <Text style={s.text}>What you paid</Text>
              <TextInput
                value={text}
                onChangeText={change}
                placeholder="$0.00"
                placeholderTextColor={C.dim}
                keyboardType="decimal-pad"
                style={[s.input, typed === undefined && { borderColor: C.warn }]}
                accessibilityLabel="Amount paid"
              />
            </View>
            <Text style={s.big}>{goalLine(opening, summary)}</Text>
            <Text style={s.dim}>
              {summary.cards} card{summary.cards === 1 ? "" : "s"} · {money(summary.average)} a pack
              {summary.best ? ` · best: ${summary.best.name} ${money(summary.best.price)}` : ""}
              {summary.unpriced ? ` · ${summary.unpriced} without a price` : ""}
            </Text>
            <ScrollView style={{ maxHeight: 280 }} contentContainerStyle={{ gap: 6 }} keyboardShouldPersistTaps="handled">
              {!summary.packs.length && <Text style={s.dim}>Scan the first pack's cards, then tap Next pack.</Text>}
              {summary.packs.map((p) => (
                <View key={p.pack} style={s.row}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.text}>Pack {p.pack}</Text>
                    <Text style={s.dim} numberOfLines={1}>
                      {p.cards} card{p.cards === 1 ? "" : "s"}{p.best ? ` · ${p.best.name} ${money(p.best.price)}` : ""}
                    </Text>
                  </View>
                  <Text style={s.price}>{money(p.total)}</Text>
                </View>
              ))}
            </ScrollView>
            <View style={s.actions}>
              <Pressable onPress={onEnd} hitSlop={8}><Text style={{ color: C.bad }}>End opening</Text></Pressable>
              <View style={{ flexDirection: "row", gap: 20 }}>
                {summary.cards > 0 && (
                  <Pressable onPress={() => { Share.share({ message: openingText(opening, summary) }).catch(() => {}); }} hitSlop={8}>
                    <Text style={s.link}>Share</Text>
                  </Pressable>
                )}
                <Pressable onPress={onClose} hitSlop={8}><Text style={s.link}>Done</Text></Pressable>
              </View>
            </View>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = themed(() => StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.overlay, paddingHorizontal: 14, paddingVertical: 8, marginHorizontal: 10, marginTop: 6, borderRadius: Math.min(L.radius, 16), borderWidth: 1, borderColor: C.line },
  barTitle: { color: C.text, fontWeight: "700", fontSize: 14 },
  track: { height: 6, borderRadius: 3, backgroundColor: C.line, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3 },
  btn: { backgroundColor: C.accent, paddingHorizontal: 14, paddingVertical: 9, borderRadius: L.pill },
  btnText: { color: C.onAccent, fontWeight: "700", fontSize: 13 },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "flex-end" },
  sheet: { backgroundColor: C.sheet, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, gap: 10 },
  title: { color: C.text, fontSize: 18, ...display() },
  big: { color: C.text, fontSize: 16, fontWeight: "700" },
  line: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  input: { width: 120, backgroundColor: C.card, color: C.text, borderRadius: 10, borderWidth: 1, borderColor: C.line, paddingHorizontal: 12, height: 44, textAlign: "right" },
  row: { flexDirection: "row", alignItems: "center", gap: 10, padding: 10, borderRadius: Math.min(L.radius, 16), backgroundColor: C.card },
  text: { color: C.text },
  dim: { color: C.dim, fontSize: 12 },
  price: { color: C.good, ...display() },
  link: { color: C.accent, fontWeight: "600" },
  actions: { flexDirection: "row", justifyContent: "space-between", paddingTop: 6 },
}));

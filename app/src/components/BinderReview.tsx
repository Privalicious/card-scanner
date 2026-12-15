import { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { money, pickFinish, priceOf } from "../lib/cards";
import type { CardRecord, PriceData } from "../lib/db";
import { C, display, L, label, themed } from "../lib/theme";
import { CardImage } from "./CardImage";

export interface Pocket {
  /** Cards that could be in this pocket, best first; empty if nothing was read */
  options: CardRecord[];
  /** Index into options of the chosen card, or -1 to skip the pocket */
  chosen: number;
  confident: boolean;
}

/** The pockets read from one binder-page photo; tap a pocket to change or skip its card. */
export function BinderReview({ pockets, cols, prices, foil, onChange, onAdd, onRetake }: {
  pockets: Pocket[];
  cols: number;
  prices: Map<number, PriceData>;
  foil: boolean;
  onChange: (i: number, chosen: number) => void;
  onAdd: () => void;
  onRetake: () => void;
}) {
  const { width } = useWindowDimensions();
  const [picking, setPicking] = useState<number | null>(null);
  const tile = (width - 32 - (cols - 1) * 8) / cols;
  const chosen = pockets.filter((p) => p.chosen >= 0 && p.options[p.chosen]);
  const total = chosen.reduce((sum, p) => {
    const pr = prices.get(p.options[p.chosen].pid);
    return sum + (priceOf(pr, pickFinish(pr, foil)) ?? 0);
  }, 0);
  const unsure = chosen.filter((p) => !p.confident).length;

  return (
    <Modal transparent animationType="slide" onRequestClose={onRetake}>
      <View style={s.backdrop}>
        <View style={s.sheet}>
          <Text style={s.title}>Binder page</Text>
          <Text style={s.dim}>
            {chosen.length} card{chosen.length === 1 ? "" : "s"} · {money(total)}
            {unsure ? ` · ${unsure} to check (orange)` : ""} · tap a pocket to change it
          </Text>
          <ScrollView contentContainerStyle={s.grid}>
            {pockets.map((p, i) => {
              const card = p.chosen >= 0 ? p.options[p.chosen] : undefined;
              const pr = card && prices.get(card.pid);
              return (
                <Pressable key={i} onPress={() => setPicking(i)} style={[s.pocket, { width: tile }, card && !p.confident && s.unsure]}>
                  {card ? (
                    <>
                      <CardImage card={card} width={tile - 8} />
                      <Text style={s.name} numberOfLines={1}>{card.name}</Text>
                      <Text style={s.price}>{money(priceOf(pr, pickFinish(pr, foil)))}</Text>
                    </>
                  ) : (
                    <View style={[s.empty, { height: ((tile - 8) * 88) / 63 }]}>
                      <Text style={s.dim}>{p.options.length ? "Skipped" : "Nothing read"}</Text>
                    </View>
                  )}
                </Pressable>
              );
            })}
          </ScrollView>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Pressable onPress={onRetake} style={[s.btn, { backgroundColor: C.card, flex: 1 }]}><Text style={[s.btnText, { color: C.text }]}>Retake</Text></Pressable>
            <Pressable onPress={onAdd} disabled={!chosen.length} style={[s.btn, { flex: 2 }, !chosen.length && { opacity: 0.4 }]}>
              <Text style={s.btnText}>Add {chosen.length} to list</Text>
            </Pressable>
          </View>
        </View>
      </View>
      {picking != null && (
        <Modal transparent animationType="fade" onRequestClose={() => setPicking(null)}>
          <View style={s.backdrop}>
            <View style={s.sheet}>
              <Text style={s.title}>Pocket {picking + 1}</Text>
              <ScrollView style={{ maxHeight: 380 }} contentContainerStyle={{ gap: 4 }}>
                {pockets[picking].options.map((c, j) => (
                  <Pressable key={c.pid} onPress={() => { onChange(picking, j); setPicking(null); }} style={[s.opt, pockets[picking].chosen === j && { borderColor: C.accent }]}>
                    <CardImage card={c} width={40} />
                    <View style={{ flex: 1 }}>
                      <Text style={s.name} numberOfLines={1}>{c.name}</Text>
                      <Text style={s.dim} numberOfLines={1}>{c.setName} · {c.number}</Text>
                    </View>
                  </Pressable>
                ))}
                {!pockets[picking].options.length && <Text style={s.dim}>Nothing could be read in this pocket. Scan it on its own instead.</Text>}
              </ScrollView>
              <Pressable onPress={() => { onChange(picking, -1); setPicking(null); }} style={[s.btn, { backgroundColor: C.card }]}>
                <Text style={[s.btnText, { color: C.text }]}>Skip this pocket</Text>
              </Pressable>
            </View>
          </View>
        </Modal>
      )}
    </Modal>
  );
}

const s = themed(() => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  sheet: { backgroundColor: C.sheet, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, gap: 10, maxHeight: "92%" },
  title: { color: C.text, fontSize: 18, ...display() },
  dim: { color: C.dim, fontSize: 12 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingVertical: 4 },
  pocket: { padding: 4, borderRadius: 8, borderWidth: 1, borderColor: C.line, gap: 2 },
  unsure: { borderColor: C.warn },
  empty: { borderRadius: 4, backgroundColor: C.card, alignItems: "center", justifyContent: "center" },
  name: { color: C.text, fontSize: 12, fontWeight: "600" },
  price: { color: C.good, fontSize: 12, ...display() },
  opt: { flexDirection: "row", alignItems: "center", gap: 10, padding: 8, borderRadius: Math.min(L.radius, 16), backgroundColor: C.card, borderWidth: 1, borderColor: "transparent" },
  btn: { backgroundColor: C.accent, paddingVertical: 13, borderRadius: L.pill, alignItems: "center" },
  btnText: { color: C.onAccent, fontWeight: "700" },
}));

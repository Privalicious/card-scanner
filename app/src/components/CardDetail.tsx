import * as Haptics from "expo-haptics";
import { CardImage } from "./CardImage";
import { useState } from "react";
import { Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { CONDITIONS, finishesFor, money, pickFinish, priceOf, rarityLabel, tcgplayerUrl, type Condition } from "../lib/cards";
import { addToCollection, addWant, recordOwnedPrices, type CardRecord, type PriceData } from "../lib/db";
import { GAME_LABELS } from "../lib/sync";
import { C } from "../lib/theme";

/** Full view of one card with every finish's price, and a quick add to the collection. */
export function CardDetail({ card, prices, onClose }: { card: CardRecord; prices?: PriceData; onClose: () => void }) {
  const [finish, setFinish] = useState(pickFinish(prices, false));
  const [condition, setCondition] = useState<Condition>("NM");
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(0);
  const [wanted, setWanted] = useState(false);

  const add = async () => {
    await addToCollection([{ pid: card.pid, game: card.game, finish, condition, qty, binder: null }]);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setAdded((n) => n + qty);
    recordOwnedPrices().catch(() => {});
  };

  const want = async () => {
    await addWant(card.pid, card.game, finish);
    Haptics.selectionAsync();
    setWanted(true);
  };

  return (
    <Modal animationType="slide" transparent onRequestClose={onClose}>
      <View style={s.backdrop}>
        <ScrollView style={s.sheet} contentContainerStyle={{ gap: 10, paddingBottom: 24 }}>
          <View style={{ flexDirection: "row", gap: 14 }}>
            <CardImage card={card} width={150} size="large" style={{ borderRadius: 8 }} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={s.name}>{card.name}</Text>
              <Text style={s.dim}>{GAME_LABELS[card.game]}</Text>
              <Text style={s.dim}>{card.setName} ({card.setAbbr})</Text>
              <Text style={s.dim}>{card.number ? `#${card.number} · ` : ""}{rarityLabel(card.game, card.rarity)}</Text>
            </View>
          </View>

          <Text style={s.h}>Prices (TCGplayer, near mint)</Text>
          {finishesFor(prices).map((f) => (
            <Pressable key={f} onPress={() => setFinish(f)} style={[s.priceRow, finish === f && s.priceRowOn]}>
              <Text style={s.text}>{f}</Text>
              <Text style={s.dim}>low {money(prices?.[f]?.[0])}</Text>
              <Text style={s.price}>{money(priceOf(prices, f))}</Text>
            </Pressable>
          ))}
          {!prices && <Text style={s.dim}>No price listed on TCGplayer.</Text>}

          <View style={s.row}>
            {CONDITIONS.map((c) => (
              <Pressable key={c} onPress={() => setCondition(c)} style={[s.chip, condition === c && s.chipOn]}>
                <Text style={s.text}>{c}</Text>
              </Pressable>
            ))}
          </View>
          <View style={[s.row, { alignItems: "center", justifyContent: "space-between" }]}>
            <View style={[s.row, { alignItems: "center" }]}>
              <Pressable onPress={() => setQty(Math.max(1, qty - 1))} hitSlop={8}><Text style={s.qtyBtn}>−</Text></Pressable>
              <Text style={s.text}>{qty}</Text>
              <Pressable onPress={() => setQty(qty + 1)} hitSlop={8}><Text style={s.qtyBtn}>+</Text></Pressable>
            </View>
            <Pressable onPress={add} style={s.btn}>
              <Text style={s.btnText}>Add {finish} to collection</Text>
            </Pressable>
          </View>
          {added > 0 && <Text style={{ color: C.good }}>Added {added} to your collection</Text>}
          <Pressable onPress={want} style={[s.btn, { backgroundColor: C.card, alignItems: "center" }]}>
            <Text style={s.btnText}>{wanted ? "On your want list ✓" : "Add to want list"}</Text>
          </Pressable>

          <View style={[s.row, { justifyContent: "space-between", marginTop: 8 }]}>
            <Pressable onPress={() => Linking.openURL(tcgplayerUrl(card.pid))}><Text style={s.link}>View on TCGplayer</Text></Pressable>
            <Pressable onPress={onClose}><Text style={s.link}>Close</Text></Pressable>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  sheet: { backgroundColor: C.bg, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, maxHeight: "90%" },
  img: { width: 150, aspectRatio: 63 / 88, borderRadius: 8, backgroundColor: C.line },
  name: { color: C.text, fontSize: 19, fontWeight: "700" },
  h: { color: C.text, fontWeight: "600", marginTop: 6 },
  text: { color: C.text },
  dim: { color: C.dim },
  price: { color: C.good, fontWeight: "700" },
  link: { color: C.accent, fontWeight: "600" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  priceRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 10, borderRadius: 8, backgroundColor: C.card, borderWidth: 1, borderColor: "transparent" },
  priceRowOn: { borderColor: C.accent },
  chip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, borderWidth: 1, borderColor: C.line },
  chipOn: { backgroundColor: C.accent, borderColor: C.accent },
  qtyBtn: { color: C.accent, fontSize: 22, paddingHorizontal: 6 },
  btn: { backgroundColor: C.accent, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 8 },
  btnText: { color: "white", fontWeight: "600" },
});

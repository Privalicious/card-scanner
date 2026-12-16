import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import * as Haptics from "expo-haptics";
import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { FlatList, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type ScrollViewInstance } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { CONDITIONS, finishesFor, money, pickFinish, priceOf, rarityLabel, tcgplayerUrl, type Condition } from "../lib/cards";
import {
  addToCollection, addWant, getDetails, getPrices, otherPrintings, recordOwnedPrices,
  type CardDetails, type CardRecord, type PriceData,
} from "../lib/db";
import { GAME_LABELS } from "../lib/sync";
import { C, display, L, label, themed } from "../lib/theme";
import { BinderPicker } from "./BinderPicker";
import { CardImage } from "./CardImage";
import { FoilTilt } from "./FoilTilt";
import { PriceChart } from "./PriceChart";

/**
 * Full-screen card pages: swipe left and right through the list you opened
 * the card from. Each page shows the card big, its prices per finish, rules
 * text and stats, Magic format legality, and quick adds.
 */
export function CardDetail({ cards, index, prices, onClose }: {
  cards: CardRecord[];
  index: number;
  /** Prices you already have, to show without waiting */
  prices?: Map<number, PriceData>;
  onClose: () => void;
}) {
  const { width } = useWindowDimensions();
  const [at, setAt] = useState(index);
  const [pageH, setPageH] = useState(0);
  const onViewable = useRef(({ viewableItems }: { viewableItems: { index?: number | null }[] }) => {
    const v = viewableItems[0];
    if (v?.index != null) setAt(v.index);
  }).current;

  return (
    <Modal animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={s.page}>
        <View style={s.top}>
          <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Close">
            <MaterialCommunityIcons name="close" size={26} color={C.text} />
          </Pressable>
          {cards.length > 1 && <Text style={s.dim}>{at + 1} of {cards.length} · swipe for more</Text>}
          <View style={{ width: 26 }} />
        </View>
        <FlatList
          style={{ flex: 1 }}
          onLayout={(e) => setPageH(e.nativeEvent.layout.height)}
          data={cards}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          initialScrollIndex={index}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          keyExtractor={(c) => String(c.pid)}
          windowSize={3}
          initialNumToRender={1}
          maxToRenderPerBatch={2}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
          renderItem={({ item }) => <CardPage card={item} width={width} height={pageH} known={prices?.get(item.pid)} />}
        />
      </SafeAreaView>
    </Modal>
  );
}

const legalColor = (status: string) => ({ legal: C.good, banned: C.bad, restricted: C.warn, "not legal": C.line } as Record<string, string>)[status];

/**
 * One page of the pager. It can show any printing of its card: tapping a
 * printing in the strip swaps the page to it without leaving the list.
 */
const CardPage = memo(function CardPage({ card, width, height, known }: { card: CardRecord; width: number; height: number; known?: PriceData }) {
  const [shown, setShown] = useState(card);
  const [printings, setPrintings] = useState<CardRecord[]>([]);
  const [printPrices, setPrintPrices] = useState<Map<number, PriceData>>(new Map());

  useEffect(() => {
    let live = true;
    setShown(card);
    otherPrintings(card).then(async (list) => {
      if (!live) return;
      setPrintings(list);
      if (list.length > 1) {
        const m = await getPrices(list.map((c) => c.pid));
        if (live) setPrintPrices(m);
      }
    }).catch(() => {});
    return () => { live = false; };
  }, [card]);

  const strip = printings.length > 1 ? (
    <Printings list={printings} prices={printPrices} current={shown.pid} onPick={setShown} />
  ) : null;
  const shownKnown = shown.pid === card.pid ? known : printPrices.get(shown.pid);
  return <CardBody key={shown.pid} card={shown} width={width} height={height} known={shownKnown} printings={strip} />;
});

/** A sideways strip of every printing, newest set first; the one on screen is outlined. */
function Printings({ list, prices, current, onPick }: {
  list: CardRecord[];
  prices: Map<number, PriceData>;
  current: number;
  onPick: (c: CardRecord) => void;
}) {
  // A plain sideways ScrollView (a nested horizontal FlatList stacked its cells vertically on the phone);
  // pictures are added 24 at a time as you scroll, so a card with 100+ printings stays light.
  const ref = useRef<ScrollViewInstance>(null);
  const at = Math.max(0, list.findIndex((c) => c.pid === current));
  const [count, setCount] = useState(Math.max(24, at + 8));
  const jumped = useRef(false);
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.h}>Printings ({list.length})</Text>
      <ScrollView
        ref={ref}
        horizontal
        nestedScrollEnabled
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0 }}
        contentContainerStyle={{ flexDirection: "row", gap: 10 }}
        scrollEventThrottle={100}
        onContentSizeChange={() => {
          if (!jumped.current && at > 1) ref.current?.scrollTo({ x: (at - 1) * (PRINT_W + 10), animated: false });
          jumped.current = true;
        }}
        onScroll={(e) => {
          const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
          if (count < list.length && contentOffset.x + layoutMeasurement.width > contentSize.width - PRINT_W * 3) setCount((n) => n + 24);
        }}
      >
        {list.slice(0, count).map((item) => {
          const p = prices.get(item.pid);
          const on = item.pid === current;
          return (
            <Pressable
              key={item.pid}
              onPress={() => { if (!on) { Haptics.selectionAsync(); onPick(item); } }}
              style={[s.print, on && s.printOn]}
              accessibilityRole="button"
              accessibilityLabel={`${item.setName ?? item.setAbbr ?? "Printing"}${item.number ? ` number ${item.number}` : ""}`}
              accessibilityState={{ selected: on }}
            >
              <CardImage card={item} width={PRINT_W - 8} />
              <Text style={[s.text, { fontSize: 12, fontWeight: "700" }]} numberOfLines={1}>{item.setAbbr ?? "—"}{item.number ? ` · #${item.number}` : ""}</Text>
              <Text style={[s.dim, { fontSize: 11 }]} numberOfLines={1}>{item.setName ?? ""}</Text>
              <Text style={[s.price, { fontSize: 13 }]}>{money(priceOf(p, pickFinish(p, false)))}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}
const PRINT_W = 96;

const CardBody = memo(function CardBody({ card, width, height, known, printings }: {
  card: CardRecord; width: number; height: number; known?: PriceData; printings: ReactNode;
}) {
  const [prices, setPrices] = useState<PriceData | undefined>(known);
  const [details, setDetails] = useState<CardDetails | null | undefined>(undefined);
  const [finish, setFinish] = useState(pickFinish(known, false));
  const [condition, setCondition] = useState<Condition>("NM");
  const [qty, setQty] = useState(1);
  const [binder, setBinder] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [added, setAdded] = useState(0);
  const [wanted, setWanted] = useState(false);

  useEffect(() => {
    let live = true;
    if (!known) {
      getPrices([card.pid]).then((m) => {
        if (!live) return;
        const p = m.get(card.pid);
        setPrices(p);
        setFinish(pickFinish(p, false));
      });
    }
    getDetails(card).then((d) => live && setDetails(d)).catch(() => live && setDetails(null));
    return () => { live = false; };
  }, [card, known]);

  const add = useCallback(async () => {
    await addToCollection([{ pid: card.pid, game: card.game, finish, condition, qty, binder }]);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setAdded((n) => n + qty);
    recordOwnedPrices().catch(() => {});
  }, [card, finish, condition, qty, binder]);

  const want = async () => {
    await addWant(card.pid, card.game, finish);
    Haptics.selectionAsync();
    setWanted(true);
  };

  const imgW = Math.min(width - 96, 320);
  return (
    // Each page scrolls on its own, so it needs the pager's height
    <ScrollView style={{ width, height: height || undefined }} contentContainerStyle={s.content} nestedScrollEnabled>
      <View style={{ alignItems: "center" }}>
        <FoilTilt width={imgW} height={Math.round((imgW * 88) / 63)} foil={!/normal/i.test(finish)}>
          <CardImage card={card} width={imgW} size="large" style={{ borderRadius: 12 }} />
        </FoilTilt>
      </View>
      <Text style={s.name}>{card.name}</Text>
      <Text style={s.dim}>
        {GAME_LABELS[card.game]} · {card.setName} ({card.setAbbr}){card.number ? ` · #${card.number}` : ""} · {rarityLabel(card.game, card.rarity)}
      </Text>
      {printings}

      <Text style={s.h}>Prices (TCGplayer, near mint)</Text>
      {finishesFor(prices).map((f) => (
        <Pressable key={f} onPress={() => setFinish(f)} style={[s.priceRow, finish === f && s.priceRowOn]}>
          <Text style={s.text}>{f}</Text>
          <Text style={s.dim}>low {money(prices?.[f]?.[0])}</Text>
          <Text style={s.price}>{money(priceOf(prices, f))}</Text>
        </Pressable>
      ))}
      {!prices && <Text style={s.dim}>No price listed on TCGplayer.</Text>}
      {prices && (
        <View style={s.chartBox}>
          <Text style={s.label}>{finish} · market price, weekly</Text>
          <PriceChart card={card} finish={finish} width={width - 32 - 24} />
        </View>
      )}

      <View style={s.row}>
        {CONDITIONS.map((c) => (
          <Pressable key={c} onPress={() => setCondition(c)} style={[s.chip, condition === c && s.chipOn]}>
            <Text style={s.text}>{c}</Text>
          </Pressable>
        ))}
        <Pressable onPress={() => setPicking(true)} style={[s.chip, { flexDirection: "row", gap: 4, alignItems: "center" }]}>
          <MaterialCommunityIcons name="folder-outline" size={15} color={C.text} />
          <Text style={s.text} numberOfLines={1}>{binder ?? "No binder"}</Text>
        </Pressable>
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
      {added > 0 && <Text style={{ color: C.good }}>Added {added} to {binder ?? "your collection"}</Text>}
      <Pressable onPress={want} style={[s.btn, { backgroundColor: C.card, alignItems: "center" }]}>
        <Text style={[s.btnText, { color: C.text }]}>{wanted ? "On your want list ✓" : "Add to want list"}</Text>
      </Pressable>

      {details?.legal && (
        <>
          <Text style={s.h}>Formats</Text>
          <View style={s.row}>
            {details.legal.map(([fmt, status]) => (
              <View key={fmt} style={[s.legal, { borderColor: legalColor(status) }, status === "legal" && { backgroundColor: C.accentSoft }]}>
                <Text style={[s.text, { fontSize: 13, textTransform: "capitalize" }]}>{fmt}</Text>
                <Text style={{ fontSize: 11, color: status === "not legal" ? C.dim : legalColor(status) }}>{status}</Text>
              </View>
            ))}
          </View>
        </>
      )}
      {details && details.f.length > 0 && (
        <>
          <Text style={s.h}>Card text</Text>
          <View style={s.textBox}>
            {details.f.map(([label, value], i) =>
              label === "Face" ? (
                <Text key={i} style={[s.text, { fontWeight: "700", marginTop: i ? 8 : 0 }]}>{value}</Text>
              ) : (
                <View key={i} style={{ gap: 1 }}>
                  <Text style={s.label}>{label}</Text>
                  <Text style={s.text} selectable>{value.replace(/;\s*/g, ", ")}</Text>
                </View>
              ),
            )}
          </View>
        </>
      )}
      {details === null && <Text style={[s.dim, { marginTop: 8 }]}>No card text yet. Update card data in Settings to get it.</Text>}

      <Pressable onPress={() => Linking.openURL(tcgplayerUrl(card.pid))} style={{ marginTop: 10 }}>
        <Text style={s.link}>View on TCGplayer</Text>
      </Pressable>
      {picking && <BinderPicker current={binder} onPick={(b) => { setBinder(b); setPicking(false); }} onClose={() => setPicking(false)} />}
    </ScrollView>
  );
});

const s = themed(() => StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 8 },
  content: { padding: 16, gap: 10, paddingBottom: 40 },
  name: { color: C.text, fontSize: 22, ...display(), marginTop: 4 },
  h: { color: C.text, ...display(), marginTop: 8, fontSize: 15 },
  text: { color: C.text },
  label: { color: C.dim, fontSize: 11, textTransform: "uppercase", letterSpacing: 0.5 },
  dim: { color: C.dim },
  price: { color: C.good, ...display() },
  link: { color: C.accent, fontWeight: "600" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  priceRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 10, borderRadius: Math.min(L.radius, 16), backgroundColor: C.card, borderWidth: 1, borderColor: "transparent" },
  priceRowOn: { borderColor: C.accent },
  chip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: Math.min(L.pill, 18), borderWidth: 1, borderColor: C.line, maxWidth: 180 },
  chipOn: { backgroundColor: C.accentSoft, borderColor: C.accent },
  qtyBtn: { color: C.accent, fontSize: 22, paddingHorizontal: 6 },
  btn: { backgroundColor: C.accent, paddingHorizontal: 14, paddingVertical: 10, borderRadius: L.pill },
  btnText: { color: C.onAccent, fontWeight: "600" },
  legal: { borderWidth: 1, borderRadius: Math.min(L.pill, 18), paddingHorizontal: 10, paddingVertical: 5, minWidth: 92 },
  chartBox: { backgroundColor: C.card, borderRadius: Math.min(L.radius, 16), padding: 12, gap: 6 },
  print: { width: PRINT_W, padding: 4, gap: 2, borderRadius: Math.min(L.radius, 12), backgroundColor: C.card, borderWidth: 1.5, borderColor: "transparent" },
  printOn: { borderColor: C.accent, backgroundColor: C.accentSoft },
  textBox: { backgroundColor: C.card, borderRadius: Math.min(L.radius, 16), padding: 12, gap: 8 },
}));

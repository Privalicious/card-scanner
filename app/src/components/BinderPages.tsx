import { useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import type { Row } from "../lib/filters";
import { money } from "../lib/cards";
import { C, L, themed } from "../lib/theme";
import { CardImage } from "./CardImage";

const PER_PAGE = 9;

/** The set as nine-pocket binder pages, swiped sideways. Cards you own fill their pocket; missing ones leave it empty. */
export function BinderPages({ rows, onOpen }: { rows: Row[]; onOpen: (index: number) => void }) {
  const { width } = useWindowDimensions();
  const [page, setPage] = useState(0);
  const pages: Row[][] = [];
  for (let i = 0; i < rows.length; i += PER_PAGE) pages.push(rows.slice(i, i + PER_PAGE));
  const inner = width - 24 - 20; // page margin and padding
  const pocket = Math.floor((inner - 2 - 2 * 8) / 3); // minus the page border, so three fit a row
  const owned = (p: Row[]) => p.filter((r) => r.owned).length;
  return (
    <View style={{ flex: 1 }}>
      <FlatList
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        data={pages}
        keyExtractor={(_, i) => String(i)}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
        initialNumToRender={2}
        windowSize={3}
        renderItem={({ item, index }) => (
          <View style={{ width, paddingHorizontal: 12 }}>
            <View style={s.page}>
              {item.map((r, j) => {
                const at = index * PER_PAGE + j;
                return (
                  <Pressable key={r.card.pid} onPress={() => onOpen(at)} style={{ width: pocket }}
                    accessibilityLabel={`${r.card.name}${r.owned ? ", owned" : ", missing"}`}>
                    {r.owned ? (
                      <CardImage card={r.card} width={pocket} size="large" />
                    ) : (
                      <View style={[s.empty, { width: pocket, height: Math.round((pocket * 88) / 63) }]}>
                        <Text style={s.num}>#{r.card.number || "?"}</Text>
                        <Text style={s.emptyName} numberOfLines={3}>{r.card.name}</Text>
                        <Text style={s.emptyPrice}>{money(r.price)}</Text>
                      </View>
                    )}
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}
      />
      {pages.length > 0 && (
        <Text style={s.foot}>
          Page {page + 1} of {pages.length} · {owned(pages[page] ?? [])} of {(pages[page] ?? []).length} pockets filled
        </Text>
      )}
    </View>
  );
}

const s = themed(() => StyleSheet.create({
  page: {
    flexDirection: "row", flexWrap: "wrap", gap: 8, padding: 10, borderRadius: Math.min(L.radius, 16),
    backgroundColor: C.card, borderWidth: 1, borderColor: C.line,
  },
  empty: {
    borderRadius: 8, borderWidth: 1.5, borderStyle: "dashed", borderColor: C.line, backgroundColor: C.bg,
    alignItems: "center", justifyContent: "center", padding: 6, gap: 4,
  },
  num: { color: C.dim, fontWeight: "800", fontSize: 15 },
  emptyName: { color: C.dim, fontSize: 11, textAlign: "center" },
  emptyPrice: { color: C.dim, fontSize: 11, opacity: 0.8 },
  foot: { color: C.dim, textAlign: "center", paddingVertical: 8, fontSize: 12 },
}));

import { useFocusEffect } from "expo-router";
import { CardImage } from "../components/CardImage";
import { useCallback, useEffect, useMemo, useState } from "react";
import { BackHandler, FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { CardDetail } from "../components/CardDetail";
import { money, pickFinish, priceOf } from "../lib/cards";
import { cardsInSet, getPrices, listSets, searchByName, type CardRecord, type PriceData, type SetSummary } from "../lib/db";
import type { GameKey } from "../lib/match";
import { enabledGames, GAME_LABELS } from "../lib/sync";
import { normalize } from "../lib/text";
import { C } from "../lib/theme";

/** Look up any card's price without scanning: browse sets or search by name. */
export default function Browse() {
  const [games, setGames] = useState<GameKey[]>([]);
  const [game, setGame] = useState<GameKey | null>(null);
  const [sets, setSets] = useState<SetSummary[]>([]);
  const [set, setSet] = useState<SetSummary | null>(null);
  const [cards, setCards] = useState<CardRecord[]>([]);
  const [prices, setPrices] = useState<Map<number, PriceData>>(new Map());
  const [query, setQuery] = useState("");
  const [setFilter, setSetFilter] = useState("");
  const [open, setOpen] = useState<CardRecord | null>(null);
  const [sort, setSort] = useState<SortKey>("number");

  useFocusEffect(
    useCallback(() => {
      enabledGames().then((g) => {
        setGames(g);
        setGame((cur) => (cur && g.includes(cur) ? cur : g[0] ?? null));
      });
    }, []),
  );

  useEffect(() => {
    if (!game) return;
    setSet(null);
    listSets(game).then(setSets);
  }, [game]);

  // Card list: search results when typing, otherwise the chosen set
  useEffect(() => {
    let stale = false;
    (async () => {
      const q = normalize(query);
      let list: CardRecord[] = [];
      if (game && q.length >= 2) list = await searchByName([game], q, 150);
      else if (set) list = await cardsInSet(set.id);
      if (stale) return;
      setCards(list);
      setPrices(await getPrices(list.map((c) => c.pid)));
    })();
    return () => {
      stale = true;
    };
  }, [game, set, query]);

  // Android back button leaves a set before leaving the tab
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        if (set) {
          setSet(null);
          return true;
        }
        return false;
      });
      return () => sub.remove();
    }, [set]),
  );

  const shownSets = useMemo(() => {
    const f = setFilter.trim().toLowerCase();
    return f ? sets.filter((x) => x.name.toLowerCase().includes(f) || x.abbr?.toLowerCase().includes(f)) : sets;
  }, [sets, setFilter]);

  const searching = normalize(query).length >= 2;

  // Cards come in collector-number (set) or relevance (search) order; price sorts reorder them
  const shownCards = useMemo(() => {
    if (sort === "number") return cards;
    const price = (c: CardRecord) => {
      const p = prices.get(c.pid);
      return priceOf(p, pickFinish(p, false));
    };
    const dir = sort === "high" ? -1 : 1;
    // Cards with no price always go last
    return [...cards].sort((a, b) => {
      const pa = price(a), pb = price(b);
      if (pa == null || pb == null) return pa == null ? (pb == null ? 0 : 1) : -1;
      return (pa - pb) * dir;
    });
  }, [cards, prices, sort]);

  if (!games.length) {
    return (
      <View style={[s.page, s.center]}>
        <Text style={s.dim}>Download card data in the Card data tab first.</Text>
      </View>
    );
  }

  return (
    <View style={s.page}>
      <View style={s.chips}>
        {games.map((g) => (
          <Pressable key={g} onPress={() => setGame(g)} style={[s.chip, game === g && s.chipOn]}>
            <Text style={s.chipText}>{GAME_LABELS[g]}</Text>
          </Pressable>
        ))}
      </View>
      <TextInput
        placeholder={`Search all ${game ? GAME_LABELS[game] : ""} cards by name`}
        placeholderTextColor={C.dim}
        value={query}
        onChangeText={setQuery}
        style={s.input}
        autoCorrect={false}
      />

      {(searching || set) && (
        <>
          {!searching && set && (
            <Pressable onPress={() => setSet(null)} style={s.crumb}>
              <Text style={s.link}>‹ All sets</Text>
              <Text style={s.crumbTitle} numberOfLines={1}>{set.name}</Text>
            </Pressable>
          )}
          <View style={s.sortRow}>
            <Text style={s.dim}>Sort</Text>
            {SORTS.map(([key, label]) => (
              <Pressable key={key} onPress={() => setSort(key)} style={[s.sortChip, sort === key && s.chipOn]}>
                <Text style={s.sortText}>{searching && key === "number" ? "Best match" : label}</Text>
              </Pressable>
            ))}
          </View>
          <FlatList
            data={shownCards}
            keyExtractor={(c) => String(c.pid)}
            initialNumToRender={20}
            ListEmptyComponent={<Text style={[s.dim, { padding: 20, textAlign: "center" }]}>{searching ? "No cards found" : "Loading…"}</Text>}
            renderItem={({ item }) => {
              const p = prices.get(item.pid);
              return (
                <Pressable onPress={() => setOpen(item)} style={s.row}>
                  <CardImage card={item} width={40} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.name} numberOfLines={1}>{item.name}</Text>
                    <Text style={s.dim} numberOfLines={1}>{searching ? `${item.setName} · ` : ""}#{item.number} · {item.rarity}</Text>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <Text style={s.price}>{money(priceOf(p, pickFinish(p, false)))}</Text>
                    {p && Object.keys(p).length > 1 && <Text style={s.small}>{Object.keys(p).length} finishes</Text>}
                  </View>
                </Pressable>
              );
            }}
          />
        </>
      )}
      {/* The set list stays mounted while you're in a set, so it keeps your scroll position */}
      <View style={{ flex: 1, display: searching || set ? "none" : "flex" }}>
          <TextInput
            placeholder="Filter sets"
            placeholderTextColor={C.dim}
            value={setFilter}
            onChangeText={setSetFilter}
            style={[s.input, { marginTop: 0 }]}
          />
          <FlatList
            data={shownSets}
            keyExtractor={(x) => String(x.id)}
            renderItem={({ item }) => (
              <Pressable onPress={() => setSet(item)} style={s.row}>
                <View style={{ flex: 1 }}>
                  <Text style={s.name} numberOfLines={1}>{item.name}</Text>
                  <Text style={s.dim}>{item.abbr} · {item.released?.slice(0, 4)} · {item.cards} cards</Text>
                </View>
                <Text style={s.dim}>›</Text>
              </Pressable>
            )}
          />
      </View>

      {open && <CardDetail card={open} prices={prices.get(open.pid)} onClose={() => setOpen(null)} />}
    </View>
  );
}

type SortKey = "number" | "high" | "low";
const SORTS: [SortKey, string][] = [
  ["number", "Number"],
  ["high", "Price: high to low"],
  ["low", "Price: low to high"],
];

const s = StyleSheet.create({
  sortRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingBottom: 6, flexWrap: "wrap" },
  sortChip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 14, borderWidth: 1, borderColor: C.line },
  sortText: { color: C.text, fontSize: 12 },
  page: { flex: 1, backgroundColor: C.bg },
  center: { alignItems: "center", justifyContent: "center" },
  chips: { flexDirection: "row", gap: 8, padding: 12, paddingBottom: 4 },
  chip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 18, borderWidth: 1, borderColor: C.line },
  chipOn: { backgroundColor: C.accent, borderColor: C.accent },
  chipText: { color: C.text },
  input: { backgroundColor: C.card, color: C.text, borderRadius: 8, marginHorizontal: 12, marginVertical: 8, paddingHorizontal: 12, paddingVertical: 9 },
  crumb: { flexDirection: "row", gap: 10, alignItems: "center", paddingHorizontal: 12, paddingBottom: 6 },
  crumbTitle: { color: C.text, fontWeight: "600", flex: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  img: { width: 40, aspectRatio: 63 / 88, borderRadius: 3, backgroundColor: C.line },
  name: { color: C.text, fontWeight: "600" },
  dim: { color: C.dim, fontSize: 12 },
  small: { color: C.dim, fontSize: 10 },
  price: { color: C.good, fontWeight: "700" },
  link: { color: C.accent, fontWeight: "600" },
});

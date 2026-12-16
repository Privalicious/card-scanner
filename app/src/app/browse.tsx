import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { BackHandler, FlatList, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from "react-native";
import { CardDetail } from "../components/CardDetail";
import { CardImage } from "../components/CardImage";
import { BinderPages } from "../components/BinderPages";
import { ProgressRing } from "../components/ProgressRing";
import { FilterSheet } from "../components/FilterSheet";
import { money, rarityLabel } from "../lib/cards";
import { cardsInSet, getMoves, getPrices, listSets, ownedPids, searchByName, type CardRecord, type PriceData, type SetSummary } from "../lib/db";
import { activeCount, applyFilters, DEFAULT_FILTERS, percent, rarityCounts, SORT_SHORT, type Filters, type Row } from "../lib/filters";
import type { GameKey } from "../lib/match";
import { enabledGames, GAME_LABELS } from "../lib/sync";
import { normalize } from "../lib/text";
import { C, display, L, label, themed } from "../lib/theme";

/** Look up any card's price without scanning: browse sets or search by name. */
export default function Browse() {
  const [games, setGames] = useState<GameKey[]>([]);
  const [game, setGame] = useState<GameKey | null>(null);
  const [sets, setSets] = useState<SetSummary[]>([]);
  const [set, setSet] = useState<SetSummary | null>(null);
  const [cards, setCards] = useState<CardRecord[]>([]);
  const [prices, setPrices] = useState<Map<number, PriceData>>(new Map());
  const [moves, setMoves] = useState<Map<number, Record<string, number>>>(new Map());
  const [owned, setOwned] = useState<Set<number>>(new Set());
  const [query, setQuery] = useState("");
  const [setFilter, setSetFilter] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [sheet, setSheet] = useState(false);
  const [view, setView] = useState<"list" | "grid" | "binder">("list");
  const grid = view === "grid";
  const { width } = useWindowDimensions();

  const refreshOwned = useCallback(() => {
    ownedPids().then(setOwned);
    if (game) listSets(game).then(setSets);
  }, [game]);

  useFocusEffect(
    useCallback(() => {
      enabledGames().then((g) => {
        setGames(g);
        setGame((cur) => (cur && g.includes(cur) ? cur : g[0] ?? null));
      });
      ownedPids().then(setOwned);
    }, []),
  );

  useEffect(() => {
    if (!game) return;
    setSet(null);
    setFilters(DEFAULT_FILTERS);
    listSets(game).then(setSets);
  }, [game]);

  // Card list: search results when typing, otherwise the chosen set
  useEffect(() => {
    let stale = false;
    (async () => {
      const q = normalize(query);
      let list: CardRecord[] = [];
      if (game && q.length >= 2) list = await searchByName([game], q, 300);
      else if (set) list = await cardsInSet(set.id);
      if (stale) return;
      setCards(list);
      const pids = list.map((c) => c.pid);
      const [p, m] = await Promise.all([getPrices(pids), getMoves(pids)]);
      if (stale) return;
      setPrices(p);
      setMoves(m);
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
  // A new search starts with no filters from the set you were in (sort and foil carry over)
  useEffect(() => {
    if (searching) setFilters((f) => ({ ...DEFAULT_FILTERS, sort: f.sort, foil: f.foil }));
  }, [searching]);
  const rows = useMemo(() => applyFilters(cards, prices, owned, moves, filters), [cards, prices, owned, moves, filters]);
  const rowCards = useMemo(() => rows.map((r) => r.card), [rows]);
  const rarities = useMemo(() => rarityCounts(cards), [cards]);
  const setValue = useMemo(() => rows.reduce((sum, r) => sum + (r.price ?? 0), 0), [rows]);
  const ownedHere = useMemo(() => cards.filter((c) => owned.has(c.pid)).length, [cards, owned]);
  const nFilters = activeCount(filters);
  const cols = 3;
  const tile = (width - 24 - (cols - 1) * 10) / cols;

  if (!games.length) {
    return (
      <View style={[s.page, s.center]}>
        <Text style={s.dim}>Download card data in the Settings tab first.</Text>
      </View>
    );
  }

  const renderRow = ({ item }: { item: Row }) => (
    <Pressable onPress={() => setOpen(rows.indexOf(item))} style={s.row}>
      <CardImage card={item.card} width={40} />
      <View style={{ flex: 1 }}>
        <Text style={s.name} numberOfLines={1}>{item.card.name}</Text>
        <Text style={s.dim} numberOfLines={1}>
          {searching ? `${item.card.setName} · ` : ""}{item.card.number ? `#${item.card.number} · ` : ""}{rarityLabel(item.card.game, item.card.rarity)}
          {item.owned ? <Text style={{ color: C.good }}> · Owned</Text> : null}
        </Text>
      </View>
      <View style={{ alignItems: "flex-end" }}>
        <Text style={s.price}>{money(item.price)}</Text>
        {item.change != null && <Change value={item.change} />}
        {filters.foil && <Text style={s.small}>Foil</Text>}
      </View>
    </Pressable>
  );

  const renderTile = ({ item }: { item: Row }) => (
    <Pressable onPress={() => setOpen(rows.indexOf(item))} style={{ width: tile, gap: 3 }}>
      <CardImage card={item.card} width={tile} size="large" />
      <Text style={s.tileName} numberOfLines={1}>{item.card.name}</Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Text style={s.tilePrice}>{money(item.price)}</Text>
        {item.change != null && <Change value={item.change} />}
        {item.owned && <Text style={[s.small, { color: C.good }]}>Owned</Text>}
      </View>
    </Pressable>
  );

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
            <View style={s.setHead}>
              <Pressable onPress={() => setSet(null)} hitSlop={8}>
                <Text style={s.link}>‹ All sets</Text>
              </Pressable>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <ProgressRing value={ownedHere / Math.max(1, set.cards)} size={58} />
                <View style={{ flex: 1 }}>
                  <Text style={s.setTitle} numberOfLines={1}>{set.name}</Text>
                  <Text style={s.dim}>
                    {set.abbr} · {set.cards} cards · You own {ownedHere} of {set.cards}
                  </Text>
                </View>
              </View>
            </View>
          )}
          <View style={s.tools}>
            <Pressable onPress={() => setSheet(true)} style={[s.toolBtn, nFilters > 0 && s.toolOn]}>
              <Text style={[s.toolText, nFilters > 0 && { color: C.accent, fontWeight: "700" }]}>
                {nFilters ? `Filters · ${nFilters}` : "Filters"}
              </Text>
            </Pressable>
            <Pressable onPress={() => setSheet(true)} style={s.toolBtn}>
              <Text style={s.toolText} numberOfLines={1}>{SORT_SHORT[filters.sort]}</Text>
            </Pressable>
            <View style={s.seg}>
              {(["list", "grid", "binder"] as const).map((v) => (
                <Pressable key={v} onPress={() => setView(v)} style={[s.segItem, view === v && s.segOn]} accessibilityLabel={`${v} view`}>
                  <Text style={s.segText}>{v === "list" ? "List" : v === "grid" ? "Grid" : "Binder"}</Text>
                </Pressable>
              ))}
            </View>
          </View>
          <Text style={[s.dim, { paddingHorizontal: 12, paddingBottom: 6 }]}>
            {rows.length.toLocaleString()} card{rows.length === 1 ? "" : "s"} · worth {money(setValue)}
          </Text>
          {view === "binder" ? <BinderPages rows={rows} onOpen={setOpen} /> : <FlatList
            key={grid ? "grid" : "list"}
            data={rows}
            keyExtractor={(r) => String(r.card.pid)}
            numColumns={grid ? cols : 1}
            columnWrapperStyle={grid ? { gap: 10, paddingHorizontal: 12 } : undefined}
            contentContainerStyle={grid ? { gap: 14, paddingBottom: 24 } : undefined}
            initialNumToRender={grid ? 12 : 20}
            ListEmptyComponent={
              <Text style={[s.dim, { padding: 20, textAlign: "center" }]}>
                {cards.length ? "No cards match these filters" : searching ? "No cards found" : "Loading…"}
              </Text>
            }
            renderItem={grid ? renderTile : renderRow}
          />}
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
            <Pressable onPress={() => { setFilters((f) => ({ ...DEFAULT_FILTERS, sort: f.sort, foil: f.foil })); setSet(item); }} style={s.row}>
              <ProgressRing value={item.owned / Math.max(1, item.cards)} size={40} />
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={s.name} numberOfLines={1}>{item.name}</Text>
                <Text style={s.dim}>
                  {item.abbr} · {item.released?.slice(0, 4)} · {item.cards} cards{item.owned ? ` · own ${item.owned}` : ""}
                </Text>
              </View>
              <Text style={s.dim}>›</Text>
            </Pressable>
          )}
        />
      </View>

      <FilterSheet
        visible={sheet}
        value={filters}
        rarities={rarities}
        isMagic={game === "mtg"}
        hasMoves={moves.size > 0}
        count={(f) => applyFilters(cards, prices, owned, moves, f).length}
        onApply={(f) => { setFilters(f); setSheet(false); }}
        onClose={() => setSheet(false)}
      />
      {open != null && rows[open] && (
        <CardDetail cards={rowCards} index={open} prices={prices} onClose={() => { setOpen(null); refreshOwned(); }} />
      )}
    </View>
  );
}

function Change({ value }: { value: number }) {
  return <Text style={{ fontSize: 11, fontWeight: "700", color: value > 0 ? C.good : C.bad }}>{percent(value)}</Text>;
}

const s = themed(() => StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  center: { alignItems: "center", justifyContent: "center" },
  chips: { flexDirection: "row", gap: 8, padding: 12, paddingBottom: 4 },
  chip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: Math.min(L.pill, 18), borderWidth: 1, borderColor: C.line },
  chipOn: { backgroundColor: C.accentSoft, borderColor: C.accent },
  chipText: { color: C.text },
  input: { backgroundColor: C.card, color: C.text, borderRadius: 8, marginHorizontal: 12, marginVertical: 8, paddingHorizontal: 12, paddingVertical: 9 },
  setHead: { paddingHorizontal: 12, paddingBottom: 10, gap: 3 },
  setTitle: { color: C.text, fontSize: 22, ...display() },
  tools: { flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingBottom: 8, alignItems: "center" },
  toolBtn: { flex: 1, height: 40, borderRadius: Math.min(L.pill, 18), borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  toolOn: { borderColor: C.accent, backgroundColor: C.accentSoft },
  toolText: { color: C.text, fontSize: 13 },
  seg: { flexDirection: "row", backgroundColor: C.card, borderRadius: 10, padding: 3, height: 40 },
  segItem: { paddingHorizontal: 10, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  segOn: { backgroundColor: C.accent },
  segText: { color: C.text, fontSize: 13 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  name: { color: C.text, fontWeight: "600" },
  dim: { color: C.dim, fontSize: 12 },
  small: { color: C.dim, fontSize: 10 },
  price: { color: C.good, ...display() },
  tileName: { color: C.dim, fontSize: 11 },
  tilePrice: { color: C.good, ...display(), fontSize: 13 },
  link: { color: C.accent, fontWeight: "600" },
  bar: { height: 4, borderRadius: 2, backgroundColor: C.line, marginTop: 2 },
  barFill: { height: 4, borderRadius: 2, backgroundColor: C.good },
}));

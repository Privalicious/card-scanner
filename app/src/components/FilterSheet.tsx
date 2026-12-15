import { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { DEFAULT_FILTERS, SORT_LABELS, type Filters, type Show, type SortKey } from "../lib/filters";
import { C, display, L, label, themed } from "../lib/theme";

const MTG_COLORS: [string, string][] = [["W", "White"], ["U", "Blue"], ["B", "Black"], ["R", "Red"], ["G", "Green"], ["C", "Colourless"], ["M", "Multicolour"]];
const MTG_TYPES = ["Creature", "Instant", "Sorcery", "Artifact", "Enchantment", "Planeswalker", "Land", "Battle", "Token"];
const SHOWS: [Show, string][] = [["all", "All cards"], ["owned", "I own"], ["missing", "I'm missing"]];

/**
 * Bottom sheet for sort and filters. Changes apply when you tap
 * "Show N cards"; `count` previews how many cards match the draft.
 */
export function FilterSheet({ visible, value, rarities, isMagic, hasMoves, count, onDraft, onApply, onClose }: {
  visible: boolean;
  value: Filters;
  rarities: [string, number, string][];
  isMagic: boolean;
  hasMoves: boolean;
  count: (f: Filters) => number;
  onDraft?: (f: Filters) => void;
  onApply: (f: Filters) => void;
  onClose: () => void;
}) {
  const [f, setF] = useState(value);
  const [min, setMin] = useState("");
  const [max, setMax] = useState("");
  useEffect(() => {
    if (!visible) return;
    setF(value);
    setMin(value.min != null ? String(value.min) : "");
    setMax(value.max != null ? String(value.max) : "");
  }, [visible, value]);

  const set = (patch: Partial<Filters>) => {
    const next = { ...f, ...patch };
    setF(next);
    onDraft?.(next);
  };
  const toggle = (list: string[], x: string) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
  const num = (t: string) => {
    const v = parseFloat(t.replace(/[^0-9.]/g, ""));
    return Number.isFinite(v) ? v : null;
  };
  const sorts = (Object.keys(SORT_LABELS) as SortKey[]).filter((k) => hasMoves || (k !== "gainers" && k !== "losers"));
  const n = count(f);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel="Close filters" />
      <View style={s.sheet}>
        <View style={s.handle} />
        <View style={s.head}>
          <Text style={s.title}>Filter and sort</Text>
          <Pressable onPress={() => { set(DEFAULT_FILTERS); setMin(""); setMax(""); }} hitSlop={10}>
            <Text style={s.reset}>Reset</Text>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ gap: 16, paddingBottom: 12 }}>
          <Section label="Sort by">
            <Grid cols={2}>
              {sorts.map((k) => <Toggle key={k} on={f.sort === k} label={SORT_LABELS[k]} onPress={() => set({ sort: k })} />)}
            </Grid>
          </Section>
          {rarities.length > 0 && (
            <Section label="Rarity">
              <Grid cols={3}>
                {rarities.map(([r, c, label]) => <Toggle key={r} on={f.rarities.includes(r)} label={`${label} ${c}`} onPress={() => set({ rarities: toggle(f.rarities, r) })} />)}
              </Grid>
            </Section>
          )}
          {isMagic && (
            <>
              <Section label="Colour">
                <Grid cols={4}>
                  {MTG_COLORS.map(([k, label]) => <Toggle key={k} on={f.colors.includes(k)} label={label} onPress={() => set({ colors: toggle(f.colors, k) })} />)}
                </Grid>
              </Section>
              <Section label="Card type">
                <Grid cols={3}>
                  {MTG_TYPES.map((t) => <Toggle key={t} on={f.types.includes(t)} label={t} onPress={() => set({ types: toggle(f.types, t) })} />)}
                </Grid>
              </Section>
            </>
          )}
          <View style={{ flexDirection: "row", gap: 12 }}>
            <Section label="Price ($)" style={{ flex: 1.2 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <TextInput value={min} onChangeText={(t) => { setMin(t); set({ min: num(t) }); }} placeholder="Min" placeholderTextColor={C.dim}
                  keyboardType="decimal-pad" style={s.input} accessibilityLabel="Minimum price" />
                <Text style={s.dim}>to</Text>
                <TextInput value={max} onChangeText={(t) => { setMax(t); set({ max: num(t) }); }} placeholder="Max" placeholderTextColor={C.dim}
                  keyboardType="decimal-pad" style={s.input} accessibilityLabel="Maximum price" />
              </View>
            </Section>
            <Section label="Finish" style={{ flex: 1 }}>
              <Segmented options={[["normal", "Normal"], ["foil", "Foil"]]} value={f.foil ? "foil" : "normal"} onChange={(v) => set({ foil: v === "foil" })} />
            </Section>
          </View>
          <Section label="Show">
            <Segmented options={SHOWS} value={f.show} onChange={(v) => set({ show: v as Show })} />
          </Section>
        </ScrollView>
        <Pressable onPress={() => onApply(f)} style={s.apply}>
          <Text style={s.applyText}>{n === 1 ? "Show 1 card" : `Show ${n.toLocaleString()} cards`}</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

function Section({ label, children, style }: { label: string; children: React.ReactNode; style?: object }) {
  return (
    <View style={[{ gap: 8 }, style]}>
      <Text style={s.label}>{label}</Text>
      {children}
    </View>
  );
}

function Grid({ cols, children }: { cols: number; children: React.ReactNode }) {
  return <View style={s.grid}>{wrap(children, cols)}</View>;
}

function wrap(children: React.ReactNode, cols: number) {
  const items = Array.isArray(children) ? children.flat() : [children];
  return items.map((c, i) => <View key={i} style={{ width: `${100 / cols}%`, padding: 4 }}>{c}</View>);
}

function Toggle({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.toggle, on && s.toggleOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
      <Text style={[s.toggleText, on && s.toggleTextOn]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.8}>{label}</Text>
    </Pressable>
  );
}

function Segmented<T extends string>({ options, value, onChange }: { options: [T, string][]; value: T; onChange: (v: T) => void }) {
  return (
    <View style={s.seg}>
      {options.map(([k, label]) => (
        <Pressable key={k} onPress={() => onChange(k)} style={[s.segItem, value === k && s.segOn]} accessibilityRole="button" accessibilityState={{ selected: value === k }}>
          <Text style={[s.segText, value === k && { color: C.text, fontWeight: "600" }]} numberOfLines={1}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const s = themed(() => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)" },
  sheet: { maxHeight: "85%", backgroundColor: C.sheet, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 20 },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: C.line, alignSelf: "center", marginBottom: 8 },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10 },
  title: { color: C.text, fontSize: 20, ...display() },
  reset: { color: C.accent, fontWeight: "600", fontSize: 15 },
  label: { color: C.dim, fontSize: 12, fontWeight: "600", letterSpacing: 0.8, textTransform: "uppercase" },
  grid: { flexDirection: "row", flexWrap: "wrap", margin: -4 },
  toggle: { minHeight: 40, borderRadius: Math.min(L.pill, 18), borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  toggleOn: { borderColor: C.accent, backgroundColor: C.accentSoft },
  toggleText: { color: C.text, fontSize: 12, textAlign: "center" },
  toggleTextOn: { color: C.accent, fontWeight: "600" },
  input: { flex: 1, height: 40, borderRadius: 10, backgroundColor: C.bg, color: C.text, paddingHorizontal: 8, fontSize: 14 },
  dim: { color: C.dim },
  seg: { flexDirection: "row", backgroundColor: C.bg, borderRadius: 10, padding: 3, height: 40 },
  segItem: { flex: 1, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  segOn: { backgroundColor: C.raised },
  segText: { color: C.dim, fontSize: 13 },
  apply: { marginTop: 8, height: 50, borderRadius: L.pill, backgroundColor: C.accent, alignItems: "center", justifyContent: "center" },
  applyText: { color: C.onAccent, fontWeight: "700", fontSize: 16 },
}));

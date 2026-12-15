import { useEffect, useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { listScanLog, type CardRecord, type ScanLogItem } from "../lib/db";
import { C, display, L, label, themed } from "../lib/theme";
import { CardImage } from "./CardImage";

type Item = ScanLogItem & CardRecord;

/** Every card the scanner picked up recently, newest first, with a way to put any back on the list. */
export function ScanHistory({ onRestore, onClose }: { onRestore: (items: Item[]) => void; onClose: () => void }) {
  const [items, setItems] = useState<Item[]>([]);
  const [restored, setRestored] = useState<Set<number>>(new Set());
  useEffect(() => { listScanLog().then(setItems); }, []);

  const restore = (xs: Item[]) => {
    onRestore(xs);
    setRestored((r) => new Set([...r, ...xs.map((x) => x.id)]));
  };
  const day = (at: string) => new Date(at.replace(" ", "T") + "Z").toLocaleDateString();
  const today = items.filter((i) => day(i.at) === new Date().toLocaleDateString());

  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.backdrop}>
        <View style={s.sheet}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <Text style={s.title}>Scan history</Text>
            <Pressable onPress={onClose} hitSlop={10}><Text style={s.link}>Done</Text></Pressable>
          </View>
          {today.length > 0 && (
            <Pressable onPress={() => restore(today)} style={s.btn}>
              <Text style={s.btnText}>Put all {today.length} from today back on the list</Text>
            </Pressable>
          )}
          <FlatList
            data={items}
            keyExtractor={(i) => String(i.id)}
            ListEmptyComponent={<Text style={[s.dim, { padding: 20, textAlign: "center" }]}>Cards you scan show up here.</Text>}
            renderItem={({ item, index }) => (
              <>
                {(index === 0 || day(items[index - 1].at) !== day(item.at)) && <Text style={s.day}>{day(item.at)}</Text>}
                <View style={s.row}>
                  <CardImage card={item} width={32} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.name} numberOfLines={1}>{item.name}</Text>
                    <Text style={s.dim} numberOfLines={1}>{item.setName} · {item.number} · {item.finish} · {item.condition}</Text>
                  </View>
                  {restored.has(item.id) ? (
                    <Text style={[s.dim, { color: C.good }]}>Added</Text>
                  ) : (
                    <Pressable onPress={() => restore([item])} hitSlop={8}><Text style={s.link}>Add back</Text></Pressable>
                  )}
                </View>
              </>
            )}
          />
        </View>
      </View>
    </Modal>
  );
}

const s = themed(() => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  sheet: { backgroundColor: C.sheet, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, gap: 10, height: "80%" },
  title: { color: C.text, fontSize: 18, ...display() },
  link: { color: C.accent, fontWeight: "600" },
  dim: { color: C.dim, fontSize: 12 },
  day: { color: C.dim, fontSize: 12, fontWeight: "700", paddingTop: 10, paddingBottom: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  name: { color: C.text, fontWeight: "600" },
  btn: { backgroundColor: C.card, paddingVertical: 11, borderRadius: L.pill, alignItems: "center" },
  btnText: { color: C.text, fontWeight: "600" },
}));

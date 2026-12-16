import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { createBinder, listBinders, type Binder } from "../lib/db";
import { C, display, L, label, themed } from "../lib/theme";

/** Bottom sheet to choose a binder (or none), with a box to make a new one. */
export function BinderPicker({ current, title = "Choose a binder", onPick, onClose }: {
  current: string | null;
  title?: string;
  onPick: (binder: string | null) => void;
  onClose: () => void;
}) {
  const [binders, setBinders] = useState<Binder[]>([]);
  const [name, setName] = useState("");
  useEffect(() => { listBinders().then(setBinders); }, []);

  const create = async () => {
    const n = name.trim();
    if (!n) return;
    await createBinder(n);
    onPick(n);
  };

  const Row = ({ label, value, count }: { label: string; value: string | null; count?: number }) => (
    <Pressable onPress={() => onPick(value)} style={[s.row, current === value && s.rowOn]}>
      <MaterialCommunityIcons name={value ? "folder-outline" : "folder-off-outline"} size={20} color={C.dim} />
      <Text style={s.text} numberOfLines={1}>{label}</Text>
      {count != null && <Text style={s.dim}>{count}</Text>}
      {current === value && <MaterialCommunityIcons name="check" size={20} color={C.accent} />}
    </Pressable>
  );

  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Pressable style={s.backdrop} onPress={onClose}>
        <Pressable style={s.sheet} onPress={() => {}}>
          <Text style={s.title}>{title}</Text>
          <ScrollView style={{ maxHeight: 340 }} contentContainerStyle={{ gap: 6 }} keyboardShouldPersistTaps="handled">
            <Row label="No binder" value={null} />
            {binders.map((b) => <Row key={b.name} label={b.name} value={b.name} count={b.cards} />)}
          </ScrollView>
          <View style={s.newRow}>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="New binder name"
              placeholderTextColor={C.dim}
              style={s.input}
              onSubmitEditing={create}
              returnKeyType="done"
              maxLength={40}
            />
            <Pressable onPress={create} disabled={!name.trim()} style={[s.btn, !name.trim() && { opacity: 0.4 }]}>
              <Text style={s.btnText}>Create</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = themed(() => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "flex-end" },
  sheet: { backgroundColor: C.sheet, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, gap: 10 },
  title: { color: C.text, fontSize: 18, ...display() },
  row: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: Math.min(L.radius, 16), backgroundColor: C.card },
  rowOn: { borderWidth: 1, borderColor: C.accent },
  text: { color: C.text, flex: 1 },
  dim: { color: C.dim },
  newRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  input: { flex: 1, backgroundColor: C.card, color: C.text, borderRadius: 10, paddingHorizontal: 12, height: 44 },
  btn: { backgroundColor: C.accent, paddingHorizontal: 16, height: 44, borderRadius: L.pill, justifyContent: "center" },
  btnText: { color: C.onAccent, fontWeight: "600" },
}));

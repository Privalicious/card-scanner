import { Tabs } from "expo-router/js-tabs";
import { StatusBar } from "expo-status-bar";
import { Text, type ColorValue } from "react-native";
import { C } from "../lib/theme";

const icon = (glyph: string) => ({ color }: { color: ColorValue }) => (
  <Text style={{ color, fontSize: 18 }}>{glyph}</Text>
);

export default function Layout() {
  return (
    <>
      <StatusBar style="light" />
      <Tabs
        screenOptions={{
          headerStyle: { backgroundColor: C.bg },
          headerTintColor: C.text,
          tabBarStyle: { backgroundColor: C.bg, borderTopColor: C.line },
          tabBarActiveTintColor: C.accent,
          tabBarInactiveTintColor: C.dim,
          sceneStyle: { backgroundColor: C.bg },
        }}
      >
        <Tabs.Screen name="index" options={{ title: "Scan", headerShown: false, tabBarIcon: icon("◉") }} />
        <Tabs.Screen name="browse" options={{ title: "Browse", tabBarIcon: icon("⌕") }} />
        <Tabs.Screen name="collection" options={{ title: "Collection", tabBarIcon: icon("▤") }} />
        <Tabs.Screen name="settings" options={{ title: "Card data", tabBarIcon: icon("⟳") }} />
      </Tabs>
    </>
  );
}

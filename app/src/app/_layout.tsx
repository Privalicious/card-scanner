import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useFonts } from "expo-font";
import { router } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState, type ComponentProps } from "react";
import type { ColorValue } from "react-native";
import { getMeta, setMeta } from "../lib/db";
import { LookContext } from "../lib/lookContext";
import { applyTheme, C, DEFAULT_THEME, FONT_FILES, isThemeName, L, LOOKS, type ThemeName } from "../lib/theme";

type IconName = ComponentProps<typeof MaterialCommunityIcons>["name"];

const icon = (name: IconName) => ({ color, size }: { color: ColorValue; size: number }) => (
  <MaterialCommunityIcons name={name} color={color as string} size={size ?? 24} />
);

export default function Layout() {
  const [fontsLoaded, fontError] = useFonts(FONT_FILES);
  const [look, setLookState] = useState<ThemeName | null>(null);
  const fromSettings = useRef(false);

  useEffect(() => {
    getMeta("theme")
      .then((v) => setLookState(isThemeName(v) ? v : DEFAULT_THEME))
      .catch(() => setLookState(DEFAULT_THEME));
  }, []);

  // After a look is picked the screens remount; come back to Settings where the person was.
  useEffect(() => {
    if (!fromSettings.current) return;
    const t = setTimeout(() => router.navigate("/settings"), 0);
    return () => clearTimeout(t);
  }, [look]);

  const fontsDone = fontsLoaded || !!fontError;
  // Apply during render so every style sheet built below sees the right palette and fonts.
  if (look && fontsDone && (L.name !== look || !applied.current)) {
    applyTheme(look, fontsLoaded);
    applied.current = true;
  }

  const setLook = useCallback((name: ThemeName) => {
    fromSettings.current = true;
    setLookState(name);
    setMeta("theme", name).catch(() => {});
  }, []);

  if (!look || !fontsDone) return null;
  const caps = LOOKS[look].caps && L.pill < 10;
  const labelFont = fontsLoaded ? LOOKS[look].labelFont : undefined;

  return (
    <LookContext.Provider value={{ name: look, setLook }}>
      <StatusBar style="light" />
      <Tabs
        key={look}
        screenOptions={{
          headerStyle: { backgroundColor: C.bg },
          headerTintColor: C.text,
          headerTitleStyle: LOOKS[look].display && fontsLoaded ? { fontFamily: LOOKS[look].display } : undefined,
          tabBarStyle: { backgroundColor: C.bg, borderTopColor: C.line, ...(C.glow ? { borderTopColor: C.accent } : {}) },
          tabBarActiveTintColor: C.accent2,
          tabBarInactiveTintColor: C.dim,
          tabBarLabelStyle: { ...(labelFont ? { fontFamily: labelFont } : {}), ...(caps ? { textTransform: "uppercase", letterSpacing: 0.8, fontSize: 9 } : {}) },
          sceneStyle: { backgroundColor: C.bg },
        }}
      >
        <Tabs.Screen name="index" options={{ title: "Scan", headerShown: false, tabBarIcon: icon("line-scan") }} />
        <Tabs.Screen name="browse" options={{ title: "Browse", tabBarIcon: icon("cards-outline") }} />
        <Tabs.Screen name="collection" options={{ title: "Collection", tabBarIcon: icon("bookshelf") }} />
        <Tabs.Screen name="trade" options={{ title: "Trade", tabBarIcon: icon("swap-horizontal-bold") }} />
        <Tabs.Screen name="settings" options={{ title: "Settings", tabBarIcon: icon("cog-outline") }} />
      </Tabs>
    </LookContext.Provider>
  );
}

const applied = { current: false };

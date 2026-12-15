import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { Tabs } from "expo-router/js-tabs";
import { StatusBar } from "expo-status-bar";
import type { ComponentProps } from "react";
import type { ColorValue } from "react-native";
import { C } from "../lib/theme";

type IconName = ComponentProps<typeof MaterialCommunityIcons>["name"];

const icon = (name: IconName) => ({ color, size }: { color: ColorValue; size: number }) => (
  <MaterialCommunityIcons name={name} color={color as string} size={size ?? 24} />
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
        <Tabs.Screen name="index" options={{ title: "Scan", headerShown: false, tabBarIcon: icon("line-scan") }} />
        <Tabs.Screen name="browse" options={{ title: "Browse", tabBarIcon: icon("cards-outline") }} />
        <Tabs.Screen name="collection" options={{ title: "Collection", tabBarIcon: icon("bookshelf") }} />
        <Tabs.Screen name="trade" options={{ title: "Trade", tabBarIcon: icon("swap-horizontal-bold") }} />
        <Tabs.Screen name="settings" options={{ title: "Settings", tabBarIcon: icon("cog-outline") }} />
      </Tabs>
    </>
  );
}

import { LinearGradient } from "expo-linear-gradient";
import type { ReactNode } from "react";
import { Pressable, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { C, L } from "../lib/theme";

const pair = (colors: string[]) => (colors.length > 1 ? colors : [colors[0], colors[0]]) as [string, string, ...string[]];

/** The look's main button: a gradient pill (or plate, on square looks). */
export function GradButton({ label, onPress, disabled, style, small }: { label: string; onPress: () => void; disabled?: boolean; style?: StyleProp<ViewStyle>; small?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={[{ opacity: disabled ? 0.4 : 1 }, style]} accessibilityRole="button" accessibilityLabel={label}>
      <LinearGradient
        colors={pair(L.button)}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ borderRadius: L.pill, paddingHorizontal: small ? 14 : 18, paddingVertical: small ? 9 : 13, alignItems: "center", ...(C.glow ? { shadowColor: C.glow, shadowOpacity: 0.8, shadowRadius: 10, elevation: 6 } : {}) }}
      >
        <Text style={{ color: C.onAccent, fontWeight: "700", letterSpacing: L.pill < 10 ? 0.8 : 0 }}>{L.pill < 10 ? label.toUpperCase() : label}</Text>
      </LinearGradient>
    </Pressable>
  );
}

/** A panel with a thin foil ring in the look's frame colours. */
export function FoilCard({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const r = Math.min(L.radius, 22);
  return (
    <LinearGradient colors={pair(L.frame)} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[{ borderRadius: r, padding: 1.5 }, style]}>
      <View style={{ borderRadius: r - 1.5, backgroundColor: C.card, padding: 14, gap: 2 }}>{children}</View>
    </LinearGradient>
  );
}

/** Border colours per side, so a rounded frame blends through the look's foil colours. */
export function frameBorder(): ViewStyle {
  const f = L.frame;
  return {
    borderTopColor: f[0],
    borderRightColor: f[1 % f.length],
    borderBottomColor: f[2 % f.length],
    borderLeftColor: f[3 % f.length],
  };
}

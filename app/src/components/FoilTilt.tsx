import { Accelerometer } from "expo-sensors";
import { LinearGradient } from "expo-linear-gradient";
import { useEffect, useRef } from "react";
import { Animated, StyleSheet, View } from "react-native";

const MAX_DEG = 12;

/**
 * Tilting the phone tilts the card, and a foil card catches the light: a rainbow sheen slides across it.
 * Uses the accelerometer only while the card is on screen.
 */
export function FoilTilt({ width, height, foil, children }: { width: number; height: number; foil: boolean; children: React.ReactNode }) {
  const tx = useRef(new Animated.Value(0)).current; // left/right tilt, -1..1
  const ty = useRef(new Animated.Value(0)).current; // forward/back tilt, -1..1
  useEffect(() => {
    let rest: { x: number; y: number } | null = null; // how the phone was held when the page opened
    let sx = 0, sy = 0;
    Accelerometer.setUpdateInterval(33);
    const sub = Accelerometer.addListener(({ x, y }) => {
      rest ??= { x, y };
      // Smooth, and measure from how it was first held, so holding it at any angle looks flat
      sx += (Math.max(-1, Math.min(1, (x - rest.x) * 2.2)) - sx) * 0.25;
      sy += (Math.max(-1, Math.min(1, (y - rest.y) * 2.2)) - sy) * 0.25;
      tx.setValue(sx);
      ty.setValue(sy);
    });
    return () => sub.remove();
  }, [tx, ty]);

  const rotateY = tx.interpolate({ inputRange: [-1, 1], outputRange: [`${MAX_DEG}deg`, `-${MAX_DEG}deg`] });
  const rotateX = ty.interpolate({ inputRange: [-1, 1], outputRange: [`-${MAX_DEG}deg`, `${MAX_DEG}deg`] });
  const shift = tx.interpolate({ inputRange: [-1, 1], outputRange: [-width * 0.9, width * 0.9] });
  const shiftY = ty.interpolate({ inputRange: [-1, 1], outputRange: [-height * 0.5, height * 0.5] });

  return (
    <Animated.View style={{ width, height, transform: [{ perspective: 800 }, { rotateX }, { rotateY }] }}>
      {children}
      {foil && (
        <View style={[StyleSheet.absoluteFill, { borderRadius: 12, overflow: "hidden" }]} pointerEvents="none">
          <Animated.View style={{ position: "absolute", left: -width, top: -height * 0.5, width: width * 3, height: height * 2,
            transform: [{ translateX: shift }, { translateY: shiftY }, { rotate: "-25deg" }], opacity: 0.55 }}>
            <LinearGradient
              start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }}
              colors={["transparent", "rgba(255,80,160,0.35)", "rgba(255,230,90,0.45)", "rgba(90,255,190,0.4)", "rgba(90,170,255,0.4)", "rgba(200,110,255,0.35)", "transparent"]}
              locations={[0.3, 0.38, 0.44, 0.5, 0.56, 0.62, 0.7]}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        </View>
      )}
    </Animated.View>
  );
}

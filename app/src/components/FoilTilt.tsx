import { LinearGradient } from "expo-linear-gradient";
import { StyleSheet, View } from "react-native";
import Animated, { SensorType, useAnimatedSensor, useAnimatedStyle, useFrameCallback, useSharedValue } from "react-native-reanimated";

const MAX_DEG = 12;

/**
 * Tilting the phone tilts the card, and a foil card catches the light: a rainbow sheen slides across it.
 * Runs entirely on the UI thread (sensor, smoothing and drawing), so it stays smooth while the app is busy.
 */
export function FoilTilt({ width, height, foil, children }: { width: number; height: number; foil: boolean; children: React.ReactNode }) {
  const gravity = useAnimatedSensor(SensorType.GRAVITY, { interval: 16 });
  const rest = useSharedValue<{ x: number; y: number } | null>(null); // how the phone was held when the page opened
  const tx = useSharedValue(0); // left/right tilt, -1..1
  const ty = useSharedValue(0); // forward/back tilt, -1..1

  useFrameCallback(() => {
    const { x, y } = gravity.sensor.value;
    if (x === 0 && y === 0) return; // no reading yet
    if (!rest.value) rest.value = { x, y };
    // Gravity is ~9.8 m/s²; a quarter of that off from where you held it is a full tilt
    const clamp = (v: number) => Math.max(-1, Math.min(1, v));
    const nx = clamp((x - rest.value.x) / 2.5);
    const ny = clamp((y - rest.value.y) / 2.5);
    // Only write when it visibly moves: a phone lying still then leaves the screen idle (saves battery,
    // and lets UI tests read the screen)
    if (Math.abs(nx - tx.value) > 0.004) tx.value += (nx - tx.value) * 0.2;
    if (Math.abs(ny - ty.value) > 0.004) ty.value += (ny - ty.value) * 0.2;
  });

  const card = useAnimatedStyle(() => ({
    transform: [{ perspective: 800 }, { rotateX: `${-ty.value * MAX_DEG}deg` }, { rotateY: `${tx.value * MAX_DEG}deg` }],
  }));
  const sheen = useAnimatedStyle(() => ({
    transform: [{ translateX: -tx.value * width * 0.9 }, { translateY: ty.value * height * 0.5 }, { rotate: "-25deg" }],
  }));

  return (
    <Animated.View style={[{ width, height }, card]}>
      {children}
      {foil && (
        <View style={[StyleSheet.absoluteFill, { borderRadius: 12, overflow: "hidden" }]} pointerEvents="none">
          <Animated.View style={[{ position: "absolute", left: -width, top: -height * 0.5, width: width * 3, height: height * 2, opacity: 0.55 }, sheen]}>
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

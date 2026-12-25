import { useImperativeHandle, type Ref } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { CARD_RATIO, type CardBox } from "../lib/cardTrack";
import type { GuideRect } from "../lib/print";

export interface TrackBoxHandle {
  /** Moves the box onto the card, or fades it out when there is none. `guide`: where it starts from when it appears. */
  show: (box: CardBox | null, guide: GuideRect) => void;
}

/** The box that follows the card in the camera view: a thin outline with bold corners. Moves on the UI thread. */
export function TrackBox({ ref, color }: { ref: Ref<TrackBoxHandle>; color: string }) {
  const cx = useSharedValue(0), cy = useSharedValue(0), width = useSharedValue(0), angle = useSharedValue(0), shown = useSharedValue(0);

  useImperativeHandle(ref, () => {
    let last: CardBox | null = null;
    return {
      show: (box, guide) => {
        if (box === last) return; // same outline as last time: leave the screen idle
        const appearing = !last;
        last = box;
        if (!box) {
          shown.value = withTiming(0, { duration: 180 });
          return;
        }
        if (appearing) {
          // Snap in from the guide
          cx.value = guide.x + guide.width / 2;
          cy.value = guide.y + guide.height / 2;
          width.value = guide.width;
          angle.value = 0;
        }
        const move = { duration: appearing ? 200 : 110 };
        cx.value = withTiming(box.cx, move);
        cy.value = withTiming(box.cy, move);
        width.value = withTiming(box.width, move);
        angle.value = withTiming(box.angle, move);
        shown.value = withTiming(1, { duration: 120 });
      },
    };
  }, [cx, cy, width, angle, shown]);

  const place = useAnimatedStyle(() => ({
    opacity: shown.value,
    left: cx.value - width.value / 2,
    top: cy.value - (width.value * CARD_RATIO) / 2,
    width: width.value,
    height: width.value * CARD_RATIO,
    transform: [{ rotate: `${angle.value}rad` }],
  }));

  return (
    <Animated.View style={[s.box, { borderColor: color }, place]} pointerEvents="none" accessibilityLabel="Card outline">
      {([["top", "left"], ["top", "right"], ["bottom", "left"], ["bottom", "right"]] as const).map(([v, h]) => (
        <View
          key={v + h}
          style={[s.corner, {
            [v]: -3, [h]: -3, borderColor: color,
            [v === "top" ? "borderTopWidth" : "borderBottomWidth"]: 5,
            [h === "left" ? "borderLeftWidth" : "borderRightWidth"]: 5,
            [`border${v === "top" ? "Top" : "Bottom"}${h === "left" ? "Left" : "Right"}Radius`]: 12,
          }]}
        />
      ))}
    </Animated.View>
  );
}

const s = StyleSheet.create({
  box: { position: "absolute", borderWidth: 1.5, borderRadius: 9 },
  corner: { position: "absolute", width: 28, height: 28 },
});

import { View } from "react-native";
import Svg, { Circle, Defs, LinearGradient, Stop, Text as SvgText } from "react-native-svg";
import { C } from "../lib/theme";

/** Set completion as a ring: share owned fills the ring; a complete set turns green with a tick. */
export function ProgressRing({ value, size = 40, stroke }: { value: number; size?: number; stroke?: number }) {
  const v = Math.max(0, Math.min(1, value || 0));
  const w = stroke ?? Math.max(3, size / 10);
  const r = (size - w) / 2;
  const len = 2 * Math.PI * r;
  const done = v >= 1;
  const pct = Math.floor(v * 100);
  const label = done ? "✓" : v > 0 && pct === 0 ? "<1" : String(pct);
  return (
    <View style={{ width: size, height: size }} accessibilityLabel={`${done ? 100 : pct}% complete`}>
      <Svg width={size} height={size}>
        <Defs>
          <LinearGradient id="ring" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={done ? C.good : C.accent} />
            <Stop offset="1" stopColor={done ? C.good : C.accent2} />
          </LinearGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={C.line} strokeWidth={w} fill="none" />
        {v > 0 && (
          <Circle
            cx={size / 2} cy={size / 2} r={r} stroke="url(#ring)" strokeWidth={w} fill="none" strokeLinecap="round"
            strokeDasharray={`${len} ${len}`} strokeDashoffset={len * (1 - Math.max(v, 0.02))}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        )}
        <SvgText x={size / 2} y={size / 2 + size * 0.11} fontSize={size * (done ? 0.36 : 0.28)} fontWeight="700"
          fill={done ? C.good : v > 0 ? C.text : C.dim} textAnchor="middle">{label}</SvgText>
      </Svg>
    </View>
  );
}

import { useEffect, useRef, useState } from "react";
import { Animated, View, useWindowDimensions } from "react-native";
import Svg, { Circle, Defs, Line, LinearGradient, Path, Polygon, Stop, Text as SvgText } from "react-native-svg";
import { money } from "../lib/cards";
import { C } from "../lib/theme";

const H = 162, PY = 46, ROPE = 38, MAX_TILT = 14;

/** Tilt in degrees: positive lowers the right pan ("You get"). Grows with the gap as a share of the bigger side. */
export function tiltFor(give: number, get: number) {
  const big = Math.max(give, get);
  if (!big) return 0;
  return Math.max(-1, Math.min(1, ((get - give) / big) * 2)) * MAX_TILT;
}

/** A balance scale: what you give on the left pan, what you get on the right; the heavier side sinks. */
export function TradeScale({ give, get }: { give: number; get: number }) {
  const { width: screen } = useWindowDimensions();
  const W = Math.min(300, screen - 48), PX = W / 2, ARM = W / 2 - 38;
  const target = tiltFor(give, get);
  const anim = useRef(new Animated.Value(0)).current;
  const [deg, setDeg] = useState(0);
  useEffect(() => {
    const id = anim.addListener(({ value }) => setDeg(value));
    return () => anim.removeListener(id);
  }, [anim]);
  useEffect(() => {
    Animated.spring(anim, { toValue: target, friction: 3.5, tension: 40, useNativeDriver: false }).start();
  }, [target, anim]);

  const r = (deg * Math.PI) / 180;
  const lx = PX - ARM * Math.cos(r), ly = PY - ARM * Math.sin(r);
  const rx = PX + ARM * Math.cos(r), ry = PY + ARM * Math.sin(r);
  const even = Math.abs(target) < 0.3;
  const pan = (x: number, y: number, value: number, heavy: boolean, key: string) => {
    const top = y + ROPE;
    return (
      <>
        <Line key={`${key}a`} x1={x} y1={y} x2={x - 30} y2={top} stroke={C.dim} strokeWidth={1.2} />
        <Line key={`${key}b`} x1={x} y1={y} x2={x + 30} y2={top} stroke={C.dim} strokeWidth={1.2} />
        <Path key={`${key}c`} d={`M ${x - 36} ${top} Q ${x} ${top + 22} ${x + 36} ${top} Z`} fill="url(#pan)" stroke={heavy ? C.accent : C.line} strokeWidth={1.5} />
        <SvgText key={`${key}d`} x={x} y={top + 36} fill={heavy ? C.text : C.dim} fontSize={13} fontWeight="700" textAnchor="middle">{money(value)}</SvgText>
      </>
    );
  };
  return (
    <View style={{ alignItems: "center" }} accessibilityLabel={even ? "Scale is balanced" : target > 0 ? "Scale tips toward what you get" : "Scale tips toward what you give"}>
      <Svg width={W} height={H}>
        <Defs>
          <LinearGradient id="beam" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={C.accent2} />
            <Stop offset="1" stopColor={C.accent} />
          </LinearGradient>
          <LinearGradient id="pan" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={C.raised} />
            <Stop offset="1" stopColor={C.card} />
          </LinearGradient>
        </Defs>
        <Line x1={PX} y1={PY} x2={PX} y2={H - 14} stroke={C.line} strokeWidth={4} strokeLinecap="round" />
        <Polygon points={`${PX - 26},${H - 6} ${PX + 26},${H - 6} ${PX + 14},${H - 16} ${PX - 14},${H - 16}`} fill={C.line} />
        <Line x1={lx} y1={ly} x2={rx} y2={ry} stroke="url(#beam)" strokeWidth={5} strokeLinecap="round" />
        <Circle cx={PX} cy={PY} r={7} fill={even ? C.good : C.accent} />
        {pan(lx, ly, give, give > get && !even, "l")}
        {pan(rx, ry, get, get > give && !even, "r")}
        <SvgText x={lx} y={ly - 10} fill={C.dim} fontSize={11} textAnchor="middle">GIVE</SvgText>
        <SvgText x={rx} y={ry - 10} fill={C.dim} fontSize={11} textAnchor="middle">GET</SvgText>
      </Svg>
    </View>
  );
}

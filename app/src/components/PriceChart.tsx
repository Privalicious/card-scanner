import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import Svg, { Circle, Defs, LinearGradient, Path, Stop, Text as SvgText } from "react-native-svg";
import { money } from "../lib/cards";
import { priceHistory, seriesChange, type PriceSeries } from "../lib/history";
import type { GameKey } from "../lib/match";
import { C } from "../lib/theme";

const H = 120, PAD = 8;

/** Weekly market price line for one card and finish, with high, low and change over the period. */
export function PriceChart({ card, finish, width }: { card: { pid: number; game: GameKey }; finish: string; width: number }) {
  const [series, setSeries] = useState<PriceSeries | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setSeries(undefined);
    priceHistory(card, finish).then((s) => live && setSeries(s));
    return () => { live = false; };
  }, [card, finish]);

  if (series === undefined) return <Text style={{ color: C.dim }}>Loading price history…</Text>;
  const pts = series ? series.prices.map((p, i) => [i, p] as const).filter((x): x is readonly [number, number] => x[1] != null) : [];
  if (!series || pts.length < 2) return <Text style={{ color: C.dim }}>No price history for this printing yet.</Text>;

  const vals = pts.map((p) => p[1]);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const span = hi - lo || hi * 0.1 || 1;
  const n = series.prices.length - 1;
  const x = (i: number) => PAD + (i / Math.max(1, n)) * (width - 2 * PAD);
  const y = (v: number) => PAD + (1 - (v - lo) / span) * (H - 2 * PAD - 14);
  const line = pts.map(([i, v], k) => `${k ? "L" : "M"} ${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  const area = `${line} L ${x(pts[pts.length - 1][0]).toFixed(1)} ${H - 14} L ${x(pts[0][0]).toFixed(1)} ${H - 14} Z`;
  const change = seriesChange(series);
  const up = (change ?? 0) >= 0;
  const color = Math.abs(change ?? 0) < 0.005 ? C.accent : up ? C.good : C.bad;
  const [li, lv] = pts[pts.length - 1];
  const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric" });

  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={{ color: C.dim, fontSize: 12 }}>Since {fmt(series.days[pts[0][0]])}</Text>
        {change != null && (
          <Text style={{ color, fontWeight: "700", fontSize: 12 }}>{up ? "▲" : "▼"} {Math.abs(change * 100).toFixed(0)}%</Text>
        )}
      </View>
      <Svg width={width} height={H}>
        <Defs>
          <LinearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={color} stopOpacity={0.35} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Path d={area} fill="url(#fill)" />
        <Path d={line} stroke={color} strokeWidth={2} fill="none" strokeLinejoin="round" />
        <Circle cx={x(li)} cy={y(lv)} r={4} fill={color} />
        <SvgText x={PAD} y={H - 2} fill={C.dim} fontSize={11}>low {money(lo)}</SvgText>
        <SvgText x={width - PAD} y={H - 2} fill={C.dim} fontSize={11} textAnchor="end">high {money(hi)}</SvgText>
      </Svg>
    </View>
  );
}

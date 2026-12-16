import { useEffect, useState } from "react";
import { Image, type ImageStyle, type StyleProp } from "react-native";
import { IMAGE_HEADERS, imageUrls } from "../lib/cards";
import { C } from "../lib/theme";

/** A card picture with an explicit size; tries each picture source in turn until one loads. */
export function CardImage({ card, width, size = "small", style }: {
  card: { pid: number; scry?: string | null };
  width: number;
  size?: "small" | "large";
  style?: StyleProp<ImageStyle>;
}) {
  const urls = imageUrls(card, size);
  const [i, setI] = useState(0);
  useEffect(() => setI(0), [card.pid, card.scry, size]);
  const uri = urls[Math.min(i, urls.length - 1)];
  return (
    <Image
      source={{ uri, headers: IMAGE_HEADERS }}
      style={[{ width, height: Math.round((width * 88) / 63), borderRadius: 4, backgroundColor: C.line }, style]}
      onError={() => setI((n) => (n + 1 < urls.length ? n + 1 : n))}
    />
  );
}

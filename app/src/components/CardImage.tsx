import { useEffect, useState } from "react";
import { Image, type ImageStyle, type StyleProp } from "react-native";
import { imageUrl, tcgImageUrl } from "../lib/cards";

/** A card picture with an explicit size, falling back to TCGplayer's image if the first source fails. */
export function CardImage({ card, width, size = "small", style }: {
  card: { pid: number; scry?: string | null };
  width: number;
  size?: "small" | "large";
  style?: StyleProp<ImageStyle>;
}) {
  const [uri, setUri] = useState(imageUrl(card, size));
  useEffect(() => setUri(imageUrl(card, size)), [card.pid, card.scry, size]);
  return (
    <Image
      source={{ uri }}
      style={[{ width, height: Math.round((width * 88) / 63), borderRadius: 4, backgroundColor: "#2c303a" }, style]}
      onError={() => {
        const fallback = tcgImageUrl(card.pid, size);
        if (uri !== fallback) setUri(fallback);
      }}
    />
  );
}

// App looks. Every screen reads colours from C and fonts from F; switching a look copies a new palette into them,
// bumps the version so the themed() style sheets rebuild, and the layout remounts the screens.
import type { TextStyle } from "react-native";

export type ThemeName = "holo" | "brass" | "prism" | "grimoire" | "neon";

type Palette = {
  bg: string; // page background
  card: string; // panels and rows
  raised: string; // selected segment, sheet tops
  sheet: string; // bottom sheets
  line: string; // dividers, borders
  text: string;
  dim: string;
  accent: string; // buttons, links, selected chips
  accent2: string; // second accent: active tab, highlights
  onAccent: string; // text on an accent fill
  accentSoft: string; // tinted fill behind a selected toggle
  overlay: string; // panels over the camera
  good: string;
  warn: string;
  bad: string;
  glow: string; // text glow on big numbers ("" = none)
};

type Look = {
  label: string;
  blurb: string;
  palette: Palette;
  frame: string[]; // gradient for the scan frame and value card ring
  button: string[]; // gradient for the main button
  radius: number; // panels
  pill: number; // chips and buttons
  display: string | undefined; // font for prices, totals and titles
  labelFont: string | undefined; // font for small section labels
  caps: boolean; // section labels in capitals
};

export const LOOKS: Record<ThemeName, Look> = {
  holo: {
    label: "Holo",
    blurb: "Navy with a holographic foil edge",
    palette: {
      bg: "#0b0d17", card: "#141729", raised: "#23283f", sheet: "#141729", line: "#262b45", text: "#eef0ff", dim: "#a7acc8",
      accent: "#7cf3ff", accent2: "#b9a6ff", onAccent: "#0b0d17", accentSoft: "rgba(124,243,255,0.14)", overlay: "rgba(11,13,23,0.82)",
      good: "#7cf3ff", warn: "#ffd27a", bad: "#ff8bd1", glow: "",
    },
    frame: ["#7cf3ff", "#a98bff", "#ff8bd1", "#ffd27a"],
    button: ["#7cf3ff", "#b9a6ff"],
    radius: 20, pill: 999, display: "SpaceGrotesk_700Bold", labelFont: undefined, caps: true,
  },
  brass: {
    label: "Brass",
    blurb: "Warm charcoal and brass, serif numbers",
    palette: {
      bg: "#16130e", card: "#211c15", raised: "#2d261c", sheet: "#1d1812", line: "#3a3226", text: "#f3ead8", dim: "#a99c84",
      accent: "#e2b866", accent2: "#f0cd7f", onAccent: "#16130e", accentSoft: "rgba(226,184,102,0.15)", overlay: "rgba(22,19,14,0.85)",
      good: "#e2b866", warn: "#f0a35a", bad: "#e0775a", glow: "",
    },
    frame: ["#f6dc96", "#c99a4c", "#e2b866", "#8a6a33"],
    button: ["#e2b866", "#c99a4c"],
    radius: 14, pill: 999, display: "Fraunces_700Bold", labelFont: undefined, caps: true,
  },
  prism: {
    label: "Prism Glass",
    blurb: "Frosted glass, aurora light, rainbow foil",
    palette: {
      bg: "#070814", card: "#13152a", raised: "#1e2140", sheet: "#111327", line: "#262a48", text: "#f3f4ff", dim: "#9aa0c4",
      accent: "#c7a8ff", accent2: "#8ef6ff", onAccent: "#070814", accentSoft: "rgba(199,168,255,0.16)", overlay: "rgba(20,22,48,0.72)",
      good: "#8ef6ff", warn: "#ffe08a", bad: "#ff9be6", glow: "",
    },
    frame: ["#8ef6ff", "#c7a8ff", "#ff9be6", "#ffe08a"],
    button: ["#8ef6ff", "#c7a8ff", "#ff9be6"],
    radius: 24, pill: 999, display: "Sora_700Bold", labelFont: undefined, caps: false,
  },
  grimoire: {
    label: "Grimoire",
    blurb: "Oxblood leather and gold leaf, like a spellbook",
    palette: {
      bg: "#1a0f0d", card: "#26160f", raised: "#33201a", sheet: "#21130f", line: "#4a3520", text: "#f4e6c8", dim: "#b89f78",
      accent: "#e3b75f", accent2: "#f0cd7f", onAccent: "#1a0f0d", accentSoft: "rgba(227,183,95,0.15)", overlay: "rgba(26,15,13,0.86)",
      good: "#f0cd7f", warn: "#e0a050", bad: "#e07a5a", glow: "",
    },
    frame: ["#f6dc96", "#9c7334", "#f0cd7f", "#7d5a26"],
    button: ["#f0cd7f", "#b98a3e"],
    radius: 6, pill: 6, display: "CormorantGaramond_700Bold_Italic", labelFont: "Cinzel_700Bold", caps: true,
  },
  neon: {
    label: "Neon Arcade",
    blurb: "Purple, pink and cyan neon glow",
    palette: {
      bg: "#0d0221", card: "#170736", raised: "#2a0d52", sheet: "#13052c", line: "#3b1670", text: "#f7eaff", dim: "#a48bc9",
      accent: "#ff3ea5", accent2: "#2de2e6", onAccent: "#0d0221", accentSoft: "rgba(255,62,165,0.16)", overlay: "rgba(13,2,33,0.86)",
      good: "#2de2e6", warn: "#ffd84a", bad: "#ff6b6b", glow: "#ff3ea5",
    },
    frame: ["#2de2e6", "#ff3ea5"],
    button: ["#ff3ea5", "#ff3ea5"],
    radius: 4, pill: 4, display: "ChakraPetch_700Bold", labelFont: "ChakraPetch_700Bold", caps: true,
  },
};

export const THEME_ORDER: ThemeName[] = ["holo", "brass", "prism", "grimoire", "neon"];
export const DEFAULT_THEME: ThemeName = "holo";

// Font files, loaded once at start (only the weights the looks use).
export const FONT_FILES = {
  SpaceGrotesk_700Bold: require("@expo-google-fonts/space-grotesk/700Bold/SpaceGrotesk_700Bold.ttf"),
  Fraunces_700Bold: require("@expo-google-fonts/fraunces/700Bold/Fraunces_700Bold.ttf"),
  Sora_700Bold: require("@expo-google-fonts/sora/700Bold/Sora_700Bold.ttf"),
  CormorantGaramond_700Bold_Italic: require("@expo-google-fonts/cormorant-garamond/700Bold_Italic/CormorantGaramond_700Bold_Italic.ttf"),
  Cinzel_700Bold: require("@expo-google-fonts/cinzel/700Bold/Cinzel_700Bold.ttf"),
  ChakraPetch_700Bold: require("@expo-google-fonts/chakra-petch/700Bold/ChakraPetch_700Bold.ttf"),
};

export const C: Palette = { ...LOOKS[DEFAULT_THEME].palette };
export const L = {
  name: DEFAULT_THEME as ThemeName,
  frame: LOOKS[DEFAULT_THEME].frame,
  button: LOOKS[DEFAULT_THEME].button,
  radius: LOOKS[DEFAULT_THEME].radius,
  pill: LOOKS[DEFAULT_THEME].pill,
};

let version = 0;
let fontsReady = false;

export function isThemeName(x: unknown): x is ThemeName {
  return typeof x === "string" && x in LOOKS;
}

export function applyTheme(name: ThemeName, fontsLoaded = fontsReady) {
  const look = LOOKS[name];
  fontsReady = fontsLoaded;
  Object.assign(C, look.palette);
  Object.assign(L, { name, frame: look.frame, button: look.button, radius: look.radius, pill: look.pill });
  version++;
}

/** Big numbers and titles: the look's display font, with a glow where the look has one. */
export function display(): TextStyle {
  const look = LOOKS[L.name];
  return {
    ...(fontsReady && look.display ? { fontFamily: look.display, fontWeight: "normal" } : { fontWeight: "700" }),
    ...(C.glow ? { textShadowColor: C.glow, textShadowRadius: 10, textShadowOffset: { width: 0, height: 0 } } : {}),
  };
}

/** Small section labels ("TOTAL VALUE"). */
export function label(): TextStyle {
  const look = LOOKS[L.name];
  return {
    color: C.dim,
    fontSize: 11,
    letterSpacing: look.caps ? 1.4 : 0.4,
    textTransform: look.caps ? "uppercase" : "none",
    ...(fontsReady && look.labelFont ? { fontFamily: look.labelFont } : { fontWeight: "700" }),
  };
}

/** A style sheet that rebuilds itself after the look changes. Use: const s = themed(() => StyleSheet.create({...})). */
export function themed<T extends object>(make: () => T): T {
  let cache: T | null = null;
  let at = -1;
  const get = () => {
    if (at !== version || !cache) {
      cache = make();
      at = version;
    }
    return cache;
  };
  return new Proxy({} as T, {
    get: (_t, key) => (get() as any)[key],
    has: (_t, key) => key in get(),
    ownKeys: () => Reflect.ownKeys(get()),
    getOwnPropertyDescriptor: (_t, key) => Reflect.getOwnPropertyDescriptor(get(), key),
  });
}

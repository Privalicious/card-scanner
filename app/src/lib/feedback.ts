import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio";
import * as Haptics from "expo-haptics";
import { getMeta, setMeta } from "./db";

/** How the scanner tells you it read a card. */
export interface FeedbackPrefs {
  sound: boolean;
  vibrate: boolean;
  /** Show the scanned card big for a moment after each scan */
  flash: boolean;
}
export const DEFAULT_FEEDBACK: FeedbackPrefs = { sound: true, vibrate: true, flash: true };

let prefs: FeedbackPrefs = DEFAULT_FEEDBACK;
let loaded = false;
let players: { scan: AudioPlayer; check: AudioPlayer } | null = null;

export async function loadFeedback(): Promise<FeedbackPrefs> {
  const v = await getMeta("feedback");
  prefs = { ...DEFAULT_FEEDBACK, ...(v ? (JSON.parse(v) as Partial<FeedbackPrefs>) : {}) };
  loaded = true;
  return prefs;
}

export async function saveFeedback(next: FeedbackPrefs) {
  prefs = next;
  await setMeta("feedback", JSON.stringify(next));
}

export function feedbackPrefs(): FeedbackPrefs {
  return prefs;
}

function sounds() {
  if (!players) {
    // Beeps play over music instead of pausing it
    setAudioModeAsync({ interruptionMode: "mixWithOthers", playsInSilentMode: false }).catch(() => {});
    players = {
      scan: createAudioPlayer(require("../../assets/sounds/scan.wav")),
      check: createAudioPlayer(require("../../assets/sounds/check.wav")),
    };
  }
  return players;
}

function beep(p: AudioPlayer) {
  try {
    p.seekTo(0).catch(() => {});
    p.play();
  } catch {
    // No sound is better than a stopped scan
  }
}

/** A card was added: "sure" when the printing is trusted, "check" when it should be looked at. */
export function scanFeedback(kind: "sure" | "check") {
  if (!loaded) loadFeedback().catch(() => {});
  if (prefs.vibrate) {
    Haptics.notificationAsync(kind === "sure" ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning).catch(() => {});
  }
  if (prefs.sound) beep(kind === "sure" ? sounds().scan : sounds().check);
}

/** A card worth $20 or more: a longer, heavier buzz on top of the usual feedback. */
export function bigPullFeedback() {
  if (!prefs.vibrate) return;
  for (const ms of [180, 360]) {
    setTimeout(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {}), ms);
  }
}

/** Scanning stopped to ask which card it is. */
export function askFeedback() {
  if (prefs.vibrate) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
  if (prefs.sound) beep(sounds().check);
}

/** Seconds the scanner waits after adding a card, so you can swap to the next one. */
export const SCAN_PAUSES = [1.5, 2.5, 3.5, 5];
export const DEFAULT_SCAN_PAUSE = 2.5;
export async function loadScanPause(): Promise<number> {
  const v = Number(await getMeta("scanPause"));
  return SCAN_PAUSES.includes(v) ? v : DEFAULT_SCAN_PAUSE;
}
export async function saveScanPause(v: number) {
  await setMeta("scanPause", String(v));
}

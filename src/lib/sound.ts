import { invoke, isTauri } from "@tauri-apps/api/core";

/**
 * The sounds of new messages and alerts. Made here from plain tones, so there
 * is no sound file to load and they are the same on every OS.
 */
export type Sound = "message" | "alert" | "urgent";

/** Each note: its pitch in Hz, and when it starts, in seconds. */
const NOTES: Record<Sound, Array<[number, number]>> = {
  message: [[659, 0], [880, 0.09]],
  alert: [[523, 0], [659, 0.12], [784, 0.24]],
  urgent: [[880, 0], [698, 0.16], [880, 0.42], [698, 0.58]],
};
const RANK: Record<Sound, number> = { message: 0, alert: 1, urgent: 2 };
/** A burst of messages is one sound, not a rattle. */
const QUIET_MS = 2_000;

let context: AudioContext | null = null;
let last = { at: 0, rank: -1 };

/** Plays a sound. One that follows at once only plays when it matters more. */
export function playSound(sound: Sound, always = false) {
  const now = Date.now();
  if (!always && now - last.at < QUIET_MS && RANK[sound] <= last.rank) return;
  last = { at: now, rank: RANK[sound] };
  void play(sound).catch(() => {
    /* no sound device */
  });
}

async function play(sound: Sound) {
  context ??= new AudioContext();
  if (context.state !== "running") await context.resume();
  const start = context.currentTime + 0.02;
  for (const [pitch, after] of NOTES[sound]) {
    const tone = context.createOscillator();
    const volume = context.createGain();
    tone.type = "sine";
    tone.frequency.value = pitch;
    // A quick rise and a soft fall, like a struck bell, with no clicks.
    volume.gain.setValueAtTime(0.0001, start + after);
    volume.gain.exponentialRampToValueAtTime(0.22, start + after + 0.012);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + after + 0.45);
    tone.connect(volume).connect(context.destination);
    tone.start(start + after);
    tone.stop(start + after + 0.5);
  }
}

/* ── voice ── */

// The web view of Linux has no voice of its own, so there the app asks the system's.
const viaSystem = isTauri() && /Linux/.test(navigator.userAgent);
const hasWebVoice = typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;

/** Whether this computer can read text out loud. */
export async function canSpeak(): Promise<boolean> {
  if (viaSystem) return invoke<boolean>("can_speak").catch(() => false);
  return hasWebVoice;
}

/** Reads a short text out loud, after the sound. A newer one replaces it. */
export function speak(text: string) {
  const words = text.slice(0, 200);
  window.setTimeout(() => {
    if (viaSystem) {
      void invoke("speak", { text: words }).catch(() => {});
    } else if (hasWebVoice) {
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(new SpeechSynthesisUtterance(words));
    }
  }, 900);
}

/* ── shake ── */

let still: number | undefined;

/**
 * Computers cannot vibrate, so the window's content shakes and the bell rings
 * instead. An urgent alert shakes for longer.
 */
export function shake(urgent = false) {
  const root = document.documentElement;
  window.clearTimeout(still);
  delete root.dataset.shake;
  void root.offsetWidth; // starts the animation again when one was running
  root.dataset.shake = urgent ? "urgent" : "alert";
  still = window.setTimeout(() => delete root.dataset.shake, urgent ? 1_400 : 700);
}

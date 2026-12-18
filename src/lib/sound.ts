import type { CueMode } from "../types/focus";

/**
 * Plays a single soft synthesized bell chime in foreground browser/WebView sessions
 * so reaching 00:00 signals gently without startling or breaking flow.
 */
export function playGentleCue(mode: CueMode): void {
  if (mode === "silent") return;

  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate(90);
    } catch {
      // Ignore vibration failures in desktop browsers.
    }
  }

  if (mode !== "sound_vibrate") return;
  if (typeof window === "undefined") return;

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.14, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.95);
    gain.connect(ctx.destination);

    const fundamental = ctx.createOscillator();
    fundamental.type = "sine";
    fundamental.frequency.setValueAtTime(523.25, now); // C5
    fundamental.connect(gain);

    const harmonic = ctx.createOscillator();
    harmonic.type = "triangle";
    harmonic.frequency.setValueAtTime(783.99, now); // G5
    const hGain = ctx.createGain();
    hGain.gain.setValueAtTime(0.04, now);
    hGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.6);
    harmonic.connect(hGain);
    hGain.connect(ctx.destination);

    fundamental.start(now);
    harmonic.start(now);
    fundamental.stop(now + 1.0);
    harmonic.stop(now + 0.65);

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 1200);
  } catch {
    // Ignore autoplay-blocked AudioContext errors cleanly.
  }
}

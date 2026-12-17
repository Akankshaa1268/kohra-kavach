'use client';
/** Sound, vibration and the browser voice. On AWS, lib/ai.ts speaks with Amazon Polly and falls back to this. */
let ctx: AudioContext | undefined;

/** Must be called from a tap (Start button) so browsers allow sound later. */
export function unlockAudio() {
  try { ctx ??= new AudioContext(); void ctx.resume(); } catch { /* no audio */ }
}

export function beep(times = 3, freq = 880) {
  if (!ctx) return;
  for (let i = 0; i < times; i++) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const t = ctx.currentTime + i * 0.28;
    o.type = 'square';
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.4, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.22);
  }
}

export function vibrate(pattern: number[] = [400, 100, 400, 100, 800]) {
  try { navigator.vibrate?.(pattern); } catch { /* iOS has no vibration API */ }
}

export function speak(text: string, lang: 'hi' | 'en') {
  try {
    const s = window.speechSynthesis;
    if (!s) return;
    s.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
    u.rate = 1.05;
    s.speak(u);
  } catch { /* no voice */ }
}

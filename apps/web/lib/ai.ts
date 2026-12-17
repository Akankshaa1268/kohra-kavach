'use client';
/**
 * Fog vision, voice co-pilot and spoken warnings.
 * On AWS these call the AI Lambda (Bedrock for vision and answers, Polly for the voice).
 * In local mode, or if AWS is unreachable, they fall back to on-device versions so the demo never stalls.
 */
import { loadConfig } from './config';
import { speak } from './alarm';

export type Lang = 'hi' | 'en';
export interface FogReading { visibilityM: number; level: 'dense' | 'thick' | 'moderate' | 'light'; reason: string; source: 'bedrock' | 'on-device' }
export interface CopilotContext {
  km: string;
  speedKmh: number;
  visibilityM: number;
  safeKmh: number;
  hazardAhead: { distanceM: number; kind: string } | null;
  hospital: { name: string; city: string; distanceKm: number };
}

export const levelOf = (m: number): FogReading['level'] => (m < 50 ? 'dense' : m < 150 ? 'thick' : m < 300 ? 'moderate' : 'light');
const LEVEL_HI: Record<FogReading['level'], string> = { dense: 'बहुत घना', thick: 'घना', moderate: 'हल्का', light: 'बहुत हल्का' };

async function post<T>(path: string, body: unknown, timeoutMs = 12000): Promise<T> {
  const cfg = await loadConfig();
  if (cfg.mode !== 'aws') throw new Error('local mode');
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(`${cfg.apiUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal });
    if (!r.ok) throw new Error(`${path} ${r.status}`);
    return (await r.json()) as T;
  } finally {
    clearTimeout(t);
  }
}

/* ---------- Fog vision ---------- */

/** Loads a photo and draws it small, so it is cheap to analyse and to send. */
async function toCanvas(file: Blob, maxSide = 512): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}

/**
 * On-device estimate. Fog washes out contrast and lifts the darkest colour channel
 * (the "dark channel" haze cue), so both are measured on the upper two thirds of the photo.
 */
export function estimateFogOnDevice(c: HTMLCanvasElement): FogReading {
  const ctx = c.getContext('2d')!;
  const h = Math.max(1, Math.round(c.height * 0.66));
  const { data } = ctx.getImageData(0, 0, c.width, h);
  let n = 0, sumL = 0, sumL2 = 0, sumDark = 0;
  for (let i = 0; i < data.length; i += 16) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const l = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    sumL += l; sumL2 += l * l; sumDark += Math.min(r, g, b) / 255; n++;
  }
  const mean = sumL / n;
  const contrast = Math.sqrt(Math.max(0, sumL2 / n - mean * mean));
  const dark = sumDark / n;
  const haze = Math.min(1, Math.max(0, 0.55 * dark + 0.45 * (1 - Math.min(1, contrast / 0.22))));
  const visibilityM = Math.max(10, Math.min(500, Math.round((10 + 490 * Math.pow(1 - haze, 2.2)) / 5) * 5));
  return { visibilityM, level: levelOf(visibilityM), reason: `haze ${(haze * 100).toFixed(0)}%, contrast ${(contrast * 100).toFixed(0)}%`, source: 'on-device' };
}

export async function readFog(file: Blob): Promise<FogReading> {
  const c = await toCanvas(file);
  try {
    const b64 = c.toDataURL('image/jpeg', 0.8).split(',')[1];
    const r = await post<Omit<FogReading, 'source'>>('/fog', { imageBase64: b64 }, 20000);
    const visibilityM = Math.max(10, Math.min(1000, Math.round(r.visibilityM)));
    return { visibilityM, level: levelOf(visibilityM), reason: r.reason, source: 'bedrock' };
  } catch {
    return estimateFogOnDevice(c);
  }
}

/* ---------- Voice co-pilot ---------- */

type Intent = 'hospital' | 'speed' | 'hazard' | 'fog' | 'summary';
function intentOf(q: string): Intent {
  const s = q.toLowerCase();
  if (/hospital|doctor|ambulance|अस्पताल|हॉस्पिटल|डॉक्टर|एम्बुलेंस|एंबुलेंस|मदद/.test(s)) return 'hospital';
  if (/fog|visib|see|कोहरा|धुंध|दिख/.test(s)) return 'fog';
  if (/speed|fast|slow|स्पीड|गति|रफ़्तार|रफ्तार|तेज़|तेज/.test(s)) return 'speed';
  if (/ahead|accident|crash|jam|traffic|stopped|आगे|हादसा|दुर्घटना|जाम|रुक|ट्रैफ़िक|ट्रैफिक|खतरा|ख़तरा/.test(s)) return 'hazard';
  return 'summary';
}

const KIND_HI: Record<string, string> = { brake: 'अचानक ब्रेक', stop: 'रुकी हुई गाड़ी', crash: 'दुर्घटना' };
const KIND_EN: Record<string, string> = { brake: 'a vehicle braking hard', stop: 'a stopped vehicle', crash: 'a crash' };

export function answerOnDevice(q: string, lang: Lang, c: CopilotContext): string {
  const i = intentOf(q);
  const hi = lang === 'hi';
  const lvl = levelOf(c.visibilityM);
  const fog = hi
    ? `अभी दृश्यता लगभग ${c.visibilityM} मीटर है, कोहरा ${LEVEL_HI[lvl]} है।`
    : `Visibility is about ${c.visibilityM} metres, ${lvl} fog.`;
  const speed = hi
    ? `इस कोहरे में आपकी सुरक्षित गति ${c.safeKmh} किलोमीटर प्रति घंटा है${c.speedKmh > c.safeKmh ? `, अभी आप ${c.speedKmh} पर हैं, धीमे हो जाइए।` : '।'}`
    : `Your safe speed in this fog is ${c.safeKmh} km/h${c.speedKmh > c.safeKmh ? `. You are doing ${c.speedKmh}, slow down.` : '.'}`;
  const hazard = c.hazardAhead
    ? (hi ? `आगे ${c.hazardAhead.distanceM} मीटर पर ${KIND_HI[c.hazardAhead.kind] ?? 'खतरा'} है। धीरे चलिए।` : `There is ${KIND_EN[c.hazardAhead.kind] ?? 'a hazard'} ${c.hazardAhead.distanceM} metres ahead. Slow down.`)
    : (hi ? 'अगले तीन किलोमीटर में कोई खतरा दर्ज नहीं है।' : 'No hazards reported in the next 3 km.');
  const hosp = hi
    ? `सबसे पास ${c.hospital.name}, ${c.hospital.city} है, लगभग ${c.hospital.distanceKm} किलोमीटर दूर। आपात स्थिति में 112 पर कॉल करें।`
    : `The nearest hospital is ${c.hospital.name}, ${c.hospital.city}, about ${c.hospital.distanceKm} km away. In an emergency call 112.`;
  if (i === 'hospital') return hosp;
  if (i === 'speed') return speed;
  if (i === 'hazard') return hazard;
  if (i === 'fog') return `${fog} ${speed}${c.hazardAhead ? ' ' + hazard : ''}`;
  return `${fog} ${hazard}`;
}

export async function askCopilot(question: string, lang: Lang, ctx: CopilotContext): Promise<{ answer: string; source: 'bedrock' | 'on-device' }> {
  try {
    const r = await post<{ answer: string }>('/copilot', { question, lang, context: ctx });
    if (r.answer) return { answer: r.answer, source: 'bedrock' };
  } catch { /* fall back */ }
  return { answer: answerOnDevice(question, lang, ctx), source: 'on-device' };
}

/** Speech to text in the browser (Chrome and Edge). Returns null if the browser has no recogniser. */
export function listen(lang: Lang, onText: (t: string) => void, onEnd: () => void): (() => void) | null {
  const W = window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec };
  const Rec = W.SpeechRecognition ?? W.webkitSpeechRecognition;
  if (!Rec) return null;
  const rec = new Rec();
  rec.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
  rec.interimResults = false;
  rec.maxAlternatives = 1;
  rec.onresult = (e) => { const t = e.results?.[0]?.[0]?.transcript; if (t) onText(t); };
  rec.onend = onEnd;
  rec.onerror = onEnd;
  rec.start();
  return () => { try { rec.stop(); } catch { /* already stopped */ } };
}
interface SpeechRec {
  lang: string; interimResults: boolean; maxAlternatives: number;
  onresult: (e: { results?: { [i: number]: { [j: number]: { transcript: string } } } }) => void;
  onend: () => void; onerror: () => void; start: () => void; stop: () => void;
}

/* ---------- Spoken output ---------- */

let current: HTMLAudioElement | null = null;
/** Speaks with Amazon Polly (voice Kajal) on AWS, or the browser voice otherwise. */
export async function say(text: string, lang: Lang) {
  try {
    const r = await post<{ audio: string }>('/speak', { text, lang }, 2500);
    current?.pause();
    current = new Audio(`data:audio/mpeg;base64,${r.audio}`);
    await current.play();
  } catch {
    speak(text, lang);
  }
}

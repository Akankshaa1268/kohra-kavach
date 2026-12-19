'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CORRIDORS, PROFILES, EMERGENCY, corridorOf, nearestCorridor, pointAtChainage, snapToRoad, directionOf, kmLabel, safeSpeedKmh, isHardBrake, isCrashSpike, nearestHospital, type Alert, type Corridor, type VehicleType } from '@kk/core';
import { connectIot, newId, type IotConnection } from '@/lib/iot';
import { beep, unlockAudio, vibrate } from '@/lib/alarm';
import { loadConfig } from '@/lib/config';
import { readFog, askCopilot, listen, say, type FogReading, type CopilotContext } from '@/lib/ai';
import { fogAt, fogWords } from '@/lib/live';
import { ICONS, Logo, Ticks, Wordmark } from '@/lib/ui';

type Mode = 'demo' | 'gps';
type Lang = 'hi' | 'en';
const DEMO_VISIBILITY_M = 40;
const ALERT_HOLD_MS = 12000;
const SOS_COUNTDOWN_S = 10;
const TICK_S = 0.25;
const NEAR_M = 5000;

interface Pos { lat: number; lon: number; heading: number; speedKmh: number; chainageM: number; dir: 1 | -1 }
interface LiveAlert extends Alert { receivedAt: number; chAt: number }
interface Crash { at: number; sosSent: boolean; cancelled: boolean; hospital: string; distanceKm: number }
interface Locate { state: 'idle' | 'busy' | 'done' | 'error'; text: string }

const range = (m: number) => (m >= 1000 ? `${m / 1000} km` : `${m} m`);

export default function DrivePage() {
  const [phase, setPhase] = useState<'setup' | 'drive'>('setup');
  const [vtype, setVtype] = useState<VehicleType>('car');
  const [mode, setMode] = useState<Mode>('demo');
  const [lang, setLang] = useState<Lang>('hi');
  const [roadId, setRoadId] = useState('yamuna');
  const [locate, setLocate] = useState<Locate>({ state: 'idle', text: '' });
  const [status, setStatus] = useState('idle');
  const [pos, setPos] = useState<Pos | null>(null);
  const [demoSpeed, setDemoSpeed] = useState(60);
  const [alert, setAlert] = useState<LiveAlert | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [crash, setCrash] = useState<Crash | null>(null);
  const [stoppedSafely, setStoppedSafely] = useState(false);
  const [visM, setVisM] = useState(DEMO_VISIBILITY_M);
  const [fogSrc, setFogSrc] = useState('Demo fog');
  const [fogInfo, setFogInfo] = useState<FogReading | null>(null);
  const [fogBusy, setFogBusy] = useState(false);
  const [chat, setChat] = useState<{ q: string; a: string; src: string } | null>(null);
  const [listening, setListening] = useState(false);
  const [, setTick] = useState(0);

  const corridor = corridorOf(roadId);
  const vid = useRef(newId('veh'));
  const conn = useRef<IotConnection | null>(null);
  const posRef = useRef<Pos | null>(null);
  const corridorRef = useRef<Corridor>(corridor);
  const demoCh = useRef(122600);
  const demoSpeedRef = useRef(60);
  const speedRef = useRef(60);
  const autoTarget = useRef<number | null>(null);
  const autoReactAt = useRef(0);
  const stopReported = useRef(false);
  const alertRef = useRef<LiveAlert | null>(null);
  const crashRef = useRef<Crash | null>(null);
  const ticks = useRef(0);
  const lastBrakeAt = useRef(0);
  const photoAt = useRef(0);
  const speedHist = useRef<{ t: number; v: number }[]>([]);
  const vtypeRef = useRef(vtype);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const langRef = useRef(lang);
  vtypeRef.current = vtype;
  langRef.current = lang;
  demoSpeedRef.current = demoSpeed;
  alertRef.current = alert;
  crashRef.current = crash;
  corridorRef.current = corridor;

  const setPosition = (p: Pos) => { posRef.current = p; setPos(p); };

  const sendEvent = useCallback((kind: 'brake' | 'stop' | 'crash') => {
    const p = posRef.current;
    if (!p || !conn.current) return;
    const now = Date.now();
    if (kind !== 'crash' && now - lastBrakeAt.current < 8000) return;
    lastBrakeAt.current = now;
    conn.current.publish(`kk/events/${vid.current}`, { vid: vid.current, type: vtypeRef.current, kind, lat: p.lat, lon: p.lon, speedKmh: p.speedKmh, heading: p.heading, road: corridorRef.current.id, ts: now, sim: modeRef.current === 'demo' || undefined });
    setSent(kind === 'crash' ? 'Crash reported · warning vehicles behind you' : kind === 'stop' ? 'You stopped · warning vehicles behind you' : 'Hard brake sent · warning vehicles behind you');
    setTimeout(() => setSent(null), 4000);
  }, []);

  // Every 250 ms: move the demo vehicle (it brakes by itself when warned); once a second, publish where we are.
  useEffect(() => {
    if (phase !== 'drive') return;
    const id = setInterval(() => {
      const now = Date.now();
      ticks.current++;
      if (mode === 'demo') {
        const prof = PROFILES[vtypeRef.current];
        const target = autoTarget.current ?? demoSpeedRef.current;
        let v = speedRef.current;
        if (now >= autoReactAt.current && v !== target) {
          const step = (v > target ? prof.decelMs2 : 1.5) * 3.6 * TICK_S;
          v = v > target ? Math.max(target, v - step) : Math.min(target, v + step);
        }
        speedRef.current = v;
        demoCh.current += (v / 3.6) * TICK_S;
        const pt = pointAtChainage(corridorRef.current.road, demoCh.current);
        setPosition({ lat: pt.lat, lon: pt.lon, heading: pt.bearing, speedKmh: v, chainageM: demoCh.current, dir: 1 });
        // Stopped because of a warning: we are now the hazard for whoever is behind us.
        if (v === 0 && autoTarget.current === 0 && !stopReported.current) {
          stopReported.current = true;
          setStoppedSafely(true);
          lastBrakeAt.current = 0;
          sendEvent('stop');
        }
      }
      if (ticks.current % 4 === 0) {
        const p = posRef.current;
        if (p && conn.current) {
          conn.current.publish(`kk/telemetry/${vid.current}`, { vid: vid.current, type: vtypeRef.current, lat: p.lat, lon: p.lon, speedKmh: Math.round(p.speedKmh), heading: p.heading, road: corridorRef.current.id, ts: now, sim: mode === 'demo' || undefined });
        }
        setAlert((a) => (a && !stopReported.current && now - a.receivedAt > ALERT_HOLD_MS ? null : a));
      }
    }, TICK_S * 1000);
    return () => clearInterval(id);
  }, [phase, mode, sendEvent]);

  // Crash countdown: if nobody taps "I'm OK" in time, send the SOS.
  useEffect(() => {
    if (!crash || crash.sosSent || crash.cancelled) return;
    const id = setInterval(() => {
      const c = crashRef.current;
      if (!c || c.sosSent || c.cancelled) return;
      if (Date.now() - c.at >= SOS_COUNTDOWN_S * 1000) sendSos();
      else setTick((t) => t + 1);
    }, 250);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [crash]);

  // Smooth countdown redraw while a warning is on screen.
  useEffect(() => {
    if (!alert) return;
    const id = setInterval(() => setTick((t) => t + 1), 200);
    return () => clearInterval(id);
  }, [alert]);

  // Real GPS mode: follow the phone, and switch to whichever covered expressway it is on.
  useEffect(() => {
    if (phase !== 'drive' || mode !== 'gps' || !navigator.geolocation) return;
    const w = navigator.geolocation.watchPosition((g) => {
      const { latitude: lat, longitude: lon } = g.coords;
      const near = nearestCorridor(lat, lon);
      if (near.offsetM < NEAR_M && near.corridor.id !== corridorRef.current.id) { corridorRef.current = near.corridor; setRoadId(near.corridor.id); }
      const road = corridorRef.current.road;
      const speedKmh = (g.coords.speed ?? 0) * 3.6;
      const snap = snapToRoad(road, lat, lon);
      const heading = g.coords.heading ?? snap.bearing;
      setPosition({ lat, lon, heading, speedKmh, chainageM: snap.chainageM, dir: directionOf(snap.bearing, g.coords.heading) });
      const now = Date.now();
      speedHist.current = [...speedHist.current.filter((s) => now - s.t < 2500), { t: now, v: speedKmh }];
      const drop = Math.max(...speedHist.current.map((s) => s.v)) - speedKmh;
      if (isHardBrake(0, drop) && speedKmh < 60) sendEvent('brake');
    }, () => setStatus('location denied'), { enableHighAccuracy: true, maximumAge: 0 });
    return () => navigator.geolocation.clearWatch(w);
  }, [phase, mode, sendEvent]);

  // Real GPS mode: live visibility where the phone is, every 10 minutes (a fog photo wins for 10 minutes).
  useEffect(() => {
    if (phase !== 'drive' || mode !== 'gps') return;
    const read = async () => {
      const p = posRef.current;
      if (!p || Date.now() - photoAt.current < 10 * 60000) return;
      try {
        const v = await fogAt(p.lat, p.lon);
        if (v != null) { setVisM(Math.min(v, 2000)); setFogSrc(`Open-Meteo · ${fogWords(v)}`); }
      } catch { /* offline: keep the last value */ }
    };
    const first = setTimeout(read, 3000);
    const id = setInterval(read, 10 * 60000);
    return () => { clearTimeout(first); clearInterval(id); };
  }, [phase, mode]);

  // Motion sensor: sustained deceleration of 3.5 m/s² or more for half a second = hard brake.
  useEffect(() => {
    if (phase !== 'drive') return;
    let since = 0;
    const onMotion = (e: DeviceMotionEvent) => {
      const a = e.acceleration;
      if (!a) return;
      const mag = Math.hypot(a.x ?? 0, a.y ?? 0, a.z ?? 0);
      const now = Date.now();
      if (isCrashSpike(mag)) { triggerCrash(); return; }
      if (isHardBrake(mag)) { since ||= now; if (now - since >= 500) { sendEvent('brake'); since = 0; } } else since = 0;
    };
    window.addEventListener('devicemotion', onMotion);
    return () => window.removeEventListener('devicemotion', onMotion);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, sendEvent]);

  useEffect(() => () => conn.current?.close(), []);

  function locateMe() {
    if (!navigator.geolocation) { setLocate({ state: 'error', text: 'This browser cannot share location.' }); return; }
    setLocate({ state: 'busy', text: 'Finding you…' });
    navigator.geolocation.getCurrentPosition((g) => {
      const n = nearestCorridor(g.coords.latitude, g.coords.longitude);
      setRoadId(n.corridor.id);
      const km = Math.round(n.offsetM / 100) / 10;
      setLocate({ state: 'done', text: n.offsetM < NEAR_M ? `You are on the ${n.corridor.name}, near ${kmLabel(n.chainageM)}.` : `Nearest covered road: ${n.corridor.name}, ${km} km away.` });
      if (n.offsetM < NEAR_M) setMode('gps');
    }, () => setLocate({ state: 'error', text: 'Location was blocked. Pick your expressway instead.' }), { enableHighAccuracy: true, timeout: 12000 });
  }

  async function start() {
    unlockAudio();
    try { await (DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> }).requestPermission?.(); } catch { /* not iOS */ }
    try { await (navigator as Navigator & { wakeLock?: { request: (t: string) => Promise<unknown> } }).wakeLock?.request('screen'); } catch { /* optional */ }
    setPhase('drive');
    setStatus('connecting');
    const c = corridorRef.current;
    if (mode === 'demo') {
      demoCh.current = (c.demoKm - 1.4) * 1000;
      speedRef.current = demoSpeed;
      setVisM(DEMO_VISIBILITY_M);
      setFogSrc('Demo fog');
      const pt = pointAtChainage(c.road, demoCh.current);
      setPosition({ lat: pt.lat, lon: pt.lon, heading: pt.bearing, speedKmh: demoSpeed, chainageM: demoCh.current, dir: 1 });
    } else {
      setFogSrc('Reading live fog…');
    }
    try {
      const cn = await connectIot(vid.current, setStatus);
      conn.current = cn;
      cn.client.subscribe(`kk/alerts/${vid.current}`, { qos: 1 });
      cn.client.on('message', (_t, buf) => {
        try {
          const a = JSON.parse(buf.toString()) as Alert;
          if (crashRef.current) return;
          if (speedRef.current === 0 && stopReported.current) return; // already stopped and already warning others
          setAlert({ ...a, receivedAt: Date.now(), chAt: posRef.current?.chainageM ?? 0 });
          setStoppedSafely(false);
          if (mode === 'demo') {
            // The demo driver reacts like a real one would: brake to a stop, or slow to the safe speed.
            const target = a.severity === 'CRITICAL' ? 0 : Math.min(speedRef.current, a.safeSpeedKmh);
            if (autoTarget.current === null || target < autoTarget.current) {
              autoTarget.current = target;
              autoReactAt.current = Date.now() + 800;
              stopReported.current = false;
            }
          }
          vibrate();
          beep(a.severity === 'CRITICAL' ? 3 : 2, a.severity === 'CRITICAL' ? 880 : 660);
          say(langRef.current === 'hi' ? a.messageHi : a.messageEn, langRef.current);
        } catch { /* ignore */ }
      });
    } catch (e) {
      setStatus(`error: ${(e as Error).message}`);
    }
  }

  async function onFogPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setFogBusy(true);
    try {
      const r = await readFog(f);
      photoAt.current = Date.now();
      setVisM(r.visibilityM);
      setFogInfo(r);
      setFogSrc(`${r.source === 'bedrock' ? 'AI fog vision' : 'On-device'} · ${r.level}`);
      const p = posRef.current;
      conn.current?.publish(`kk/fog/${corridorRef.current.id}`, { vid: vid.current, road: corridorRef.current.id, km: p ? kmLabel(p.chainageM) : '', chainageM: p?.chainageM ?? 0, lat: p?.lat, lon: p?.lon, visibilityM: r.visibilityM, level: r.level, source: r.source, ts: Date.now() });
      const safeNow = safeSpeedKmh(r.visibilityM, vtypeRef.current);
      say(langRef.current === 'hi'
        ? `दृश्यता लगभग ${r.visibilityM} मीटर। सुरक्षित गति ${safeNow} किलोमीटर प्रति घंटा।`
        : `Visibility about ${r.visibilityM} metres. Safe speed ${safeNow} kilometres per hour.`, langRef.current);
    } finally {
      setFogBusy(false);
    }
  }

  async function copilotContext(): Promise<CopilotContext> {
    const p = posRef.current;
    const ch = p?.chainageM ?? 0;
    const dir = p?.dir ?? 1;
    let hazardAhead: CopilotContext['hazardAhead'] = null;
    try {
      const cfg = await loadConfig();
      const st = await fetch(`${cfg.apiUrl}/state`).then((r) => r.json()) as { hazards?: { road?: string; chainageM: number; dir: number; kind: string; sourceVid?: string }[] };
      const ahead = (st.hazards ?? [])
        .filter((h) => (h.road ?? 'yamuna') === corridorRef.current.id && h.dir === dir && h.sourceVid !== vid.current)
        .map((h) => ({ d: Math.round((h.chainageM - ch) * dir), kind: h.kind }))
        .filter((h) => h.d > 0 && h.d < 3000)
        .sort((a, b) => a.d - b.d)[0];
      if (ahead) hazardAhead = { distanceM: Math.round(ahead.d / 10) * 10, kind: ahead.kind };
    } catch { /* no state, answer without it */ }
    const near = nearestHospital(p?.lat ?? corridorRef.current.towns[0].lat, p?.lon ?? corridorRef.current.towns[0].lon);
    return {
      km: p ? kmLabel(ch) : 'unknown', speedKmh: Math.round(p?.speedKmh ?? 0), visibilityM: visM, safeKmh: safeSpeedKmh(visM, vtypeRef.current),
      hazardAhead, hospital: { name: near.hospital.name, city: near.hospital.city, distanceKm: near.distanceKm }
    };
  }

  async function ask(q: string) {
    unlockAudio();
    setChat({ q, a: '…', src: '' });
    const r = await askCopilot(q, langRef.current, await copilotContext());
    setChat({ q, a: r.answer, src: r.source === 'bedrock' ? 'Bedrock' : 'on-device' });
    say(r.answer, langRef.current);
  }

  function onMic() {
    unlockAudio();
    if (listening) return;
    const stop = listen(langRef.current, (t) => { void ask(t); }, () => setListening(false));
    if (!stop) { setChat({ q: '', a: lang === 'hi' ? 'यह ब्राउज़र आवाज़ नहीं सुन सकता। नीचे का सवाल चुनिए।' : 'This browser cannot listen. Tap a question instead.', src: '' }); return; }
    setListening(true);
  }

  function driveOn() {
    autoTarget.current = null;
    stopReported.current = false;
    setStoppedSafely(false);
    setAlert(null);
    setDemoSpeed(60);
  }

  function hardBrake() {
    lastBrakeAt.current = 0;
    autoTarget.current = 0;
    autoReactAt.current = 0;
    stopReported.current = true; // this tap already reports the brake
    if (mode === 'demo') speedRef.current = Math.min(speedRef.current, 15);
    sendEvent('brake');
  }

  function triggerCrash() {
    if (crashRef.current && !crashRef.current.cancelled) return;
    const p = posRef.current;
    if (!p) return;
    unlockAudio();
    speedRef.current = 0;
    autoTarget.current = 0;
    stopReported.current = true;
    const near = nearestHospital(p.lat, p.lon);
    const c: Crash = { at: Date.now(), sosSent: false, cancelled: false, hospital: `${near.hospital.name}, ${near.hospital.city}`, distanceKm: near.distanceKm };
    crashRef.current = c;
    setCrash(c);
    setAlert(null);
    sendEvent('crash'); // warn the traffic behind straight away
    vibrate([800, 200, 800, 200, 800]);
    beep(4, 990);
    say(langRef.current === 'hi'
      ? `दुर्घटना का पता चला। क्या आप ठीक हैं? ${SOS_COUNTDOWN_S} सेकंड में मदद भेजी जाएगी।`
      : `Crash detected. Are you OK? Help will be sent in ${SOS_COUNTDOWN_S} seconds.`, langRef.current);
  }

  function sendSos() {
    const c = crashRef.current;
    const p = posRef.current;
    if (!c || c.sosSent || !p || !conn.current) return;
    const near = nearestHospital(p.lat, p.lon);
    conn.current.publish(`kk/sos/${vid.current}`, {
      vid: vid.current, type: vtypeRef.current, road: corridorRef.current.id, roadName: corridorRef.current.name, km: kmLabel(p.chainageM), lat: p.lat, lon: p.lon, ts: Date.now(),
      hospital: { name: near.hospital.name, city: near.hospital.city, distanceKm: near.distanceKm }
    });
    const next = { ...c, sosSent: true };
    crashRef.current = next;
    setCrash(next);
    say(langRef.current === 'hi' ? 'मदद भेज दी गई है।' : 'Help is on the way.', langRef.current);
  }

  function imOk() {
    if (!crashRef.current) return;
    crashRef.current = null;
    setCrash(null);
    say(langRef.current === 'hi' ? 'ठीक है। सावधान रहिए।' : 'OK. Stay safe.', langRef.current);
  }

  const langBtn = (
    <button onClick={() => setLang(lang === 'hi' ? 'en' : 'hi')} aria-label="Change voice language" className="hi" style={{ height: 36, padding: '0 14px', borderRadius: 999, border: '1px solid var(--line)', background: 'var(--card)', fontSize: 14, fontWeight: 600, color: 'var(--ink)' }}>{lang === 'hi' ? 'हिंदी' : 'English'}</button>
  );

  // ---------- Setup ----------
  if (phase === 'setup') {
    return (
      <main className="in" style={{ minHeight: '100dvh', maxWidth: 480, margin: '0 auto', padding: '24px 20px 20px', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Link href="/" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Logo size={30} /><Wordmark size={18} /></Link>
          {langBtn}
        </div>
        <h1 style={{ margin: '18px 0 0', fontSize: 40, lineHeight: 1.02, fontWeight: 600, letterSpacing: '-.04em' }}><span style={{ color: 'var(--soft)' }}>What are</span><br />you driving?</h1>
        <p style={{ margin: '10px 0 0', fontSize: 15, lineHeight: 1.5, color: 'var(--mute)' }}>Heavier vehicles need more room to stop, so they are warned earlier.</p>
        <div style={{ marginTop: 14, display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 10 }}>
          {(Object.keys(PROFILES) as VehicleType[]).map((t) => {
            const on = t === vtype;
            return (
              <button key={t} onClick={() => setVtype(t)} aria-pressed={on} style={{ textAlign: 'left', padding: '12px 14px', borderRadius: 22, border: on ? '2px solid var(--ink)' : '1px solid var(--line)', background: 'var(--card)', display: 'flex', flexDirection: 'column', gap: 6, color: 'var(--ink)', transition: 'border-color .2s' }}>
                <span style={{ width: 42, height: 42, borderRadius: 14, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: on ? 'var(--amber)' : 'var(--paper)', transition: 'background .2s' }}><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#16130F" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[t]} /></svg></span>
                <span style={{ fontSize: 18, fontWeight: 600, letterSpacing: '-.02em' }}>{PROFILES[t].label}</span>
                <span style={{ fontSize: 13, color: 'var(--mute)' }}>Warned at {range(PROFILES[t].warnRangeM)}</span>
              </button>
            );
          })}
        </div>

        <div className="card" style={{ marginTop: 10, padding: '12px 14px 12px 16px', borderRadius: 22 }}>
          <label htmlFor="road" style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--mute)' }}>EXPRESSWAY</label>
          <select id="road" className="select" value={roadId} onChange={(e) => { setRoadId(e.target.value); setLocate({ state: 'idle', text: '' }); }} style={{ width: '100%', marginTop: 2, fontSize: 18, letterSpacing: '-.02em' }}>
            {CORRIDORS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 10 }}>
            <p style={{ flex: 1, minWidth: 0, margin: 0, fontSize: 13, lineHeight: 1.4, color: locate.state === 'error' ? 'var(--hazardInk)' : 'var(--mute)' }}>{locate.text || `${corridor.from} to ${corridor.to} · ${corridor.lengthKm} km`}</p>
            <button onClick={locateMe} disabled={locate.state === 'busy'} style={{ height: 34, padding: '0 12px', borderRadius: 999, border: 0, background: 'var(--paper)', fontSize: 13, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6, flex: 'none' }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /><circle cx="12" cy="12" r="6" /></svg>
              {locate.state === 'busy' ? 'Finding…' : 'Use my location'}
            </button>
          </div>
        </div>

        <div role="radiogroup" aria-label="Location source" style={{ marginTop: 10, padding: 5, borderRadius: 999, background: 'var(--sunk)', display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }}>
          {(['demo', 'gps'] as Mode[]).map((m) => (
            <button key={m} role="radio" aria-checked={mode === m} onClick={() => setMode(m)} style={{ height: 44, borderRadius: 999, border: 0, background: mode === m ? 'var(--card)' : 'transparent', fontSize: 15, fontWeight: mode === m ? 600 : 500, color: mode === m ? 'var(--ink)' : 'var(--mute)', transition: 'background .2s' }}>{m === 'demo' ? 'Demo drive' : 'Real GPS'}</button>
          ))}
        </div>
        <p style={{ margin: '10px 4px 0', fontSize: 13, lineHeight: 1.45, color: 'var(--mute)' }}>
          {mode === 'demo' ? `You join the ${corridor.name} at km ${(corridor.demoKm - 1.4).toFixed(1)}, towards ${corridor.to}, just behind the demo traffic.` : 'Uses your real location and speed. Fog comes live from Open-Meteo for where you are.'}
        </p>
        <button className="btn btn-ink" onClick={start} style={{ marginTop: 'auto', width: '100%', height: 56 }}>Start driving<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg></button>
        <p style={{ margin: '10px 0 0', textAlign: 'center', fontSize: 12, color: 'var(--mute)' }}>Never touch your phone while driving. Warnings are spoken.</p>
      </main>
    );
  }

  // ---------- Driving HUD ----------
  const speed = Math.round(pos?.speedKmh ?? 0);
  const safe = safeSpeedKmh(visM, vtype);
  const live = status === 'live';
  const remaining = alert ? Math.max(0, Math.round(alert.distanceM - Math.abs((pos?.chainageM ?? alert.chAt) - alert.chAt))) : 0;
  const critical = alert?.severity === 'CRITICAL';
  const brake = !!alert && critical && !stoppedSafely;
  const warn = !!alert && !critical && !stoppedSafely;
  const hi = lang === 'hi';
  const bg = brake ? '#E5482A' : warn ? '#F4A81D' : stoppedSafely ? '#DDF0E5' : '#F2EDE6';
  const fg = brake ? '#FFFFFF' : '#16130F';
  const cardBg = brake ? 'rgba(255,255,255,.16)' : warn ? 'rgba(255,255,255,.45)' : '#FFFFFF';
  const chipBg = brake ? 'rgba(255,255,255,.18)' : warn ? 'rgba(255,255,255,.4)' : '#FFFFFF';
  const ghostBg = brake ? 'rgba(255,255,255,.12)' : warn ? 'rgba(255,255,255,.35)' : '#FFFFFF';
  const towards = pos?.dir === -1 ? corridor.from : corridor.to;
  const frac = alert && !stoppedSafely ? remaining / Math.max(alert.distanceM, 1) : stoppedSafely ? 1 : speed / 100;
  const tickOn = brake ? '#FFFFFF' : stoppedSafely ? '#1E8A5A' : '#16130F';
  const tickOff = brake ? 'rgba(255,255,255,.28)' : warn ? 'rgba(22,19,15,.18)' : '#E1D9CE';
  const message = alert && !stoppedSafely ? (hi ? alert.messageHi : alert.messageEn)
    : stoppedSafely ? (hi ? 'आप सुरक्षित रुक गए। पीछे वालों को बता दिया।' : 'You stopped safely. Vehicles behind you are warned.')
    : visM < 500 ? (hi ? `आगे कोहरा है। ${safe} से ज़्यादा न चलाइए।` : `Fog ahead. Keep under ${safe} km/h.`)
    : (hi ? 'रास्ता साफ़ है। सावधान रहिए।' : 'Road is clear. Stay alert.');
  const bigNum = alert && !stoppedSafely ? remaining : speed;
  const bigSize = String(bigNum).length >= 4 ? 54 : String(bigNum).length === 3 ? 64 : 76;
  const questions = hi ? ['कितना कोहरा है आगे?', 'मेरी सुरक्षित स्पीड?', 'नज़दीकी अस्पताल?'] : ['How foggy is it?', 'My safe speed?', 'Nearest hospital?'];

  return (
    <div className={brake ? 'flash' : undefined} style={{ minHeight: '100dvh', background: bg, color: fg, transition: 'background .45s, color .45s' }}>
      <main style={{ minHeight: '100dvh', maxWidth: 480, margin: '0 auto', padding: '20px 20px 18px', display: 'flex', flexDirection: 'column', position: 'relative' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <span style={{ height: 32, padding: '0 12px', borderRadius: 999, display: 'inline-flex', alignItems: 'center', fontSize: 13, fontWeight: 600, background: chipBg }}>{PROFILES[vtype].label} · {mode === 'demo' ? 'Demo' : 'GPS'}</span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600 }}><span className={live ? 'blink dot' : 'dot'} style={{ background: brake ? '#FFFFFF' : live ? '#1E8A5A' : '#F4A81D' }} />{live ? 'Live' : status}</span>
            {langBtn}
          </span>
        </div>
        <p style={{ margin: '10px 0 0', fontSize: 14, opacity: 0.75 }}>{corridor.short} · {pos ? kmLabel(pos.chainageM) : '…'} · towards {towards}</p>

        <p className="label" style={{ margin: '14px 0 0', textAlign: 'center', color: 'inherit', opacity: 0.8 }}>
          {stoppedSafely ? `Stopped ${remaining} m before the hazard` : brake ? 'Stopped vehicle ahead' : warn ? 'Traffic braking ahead' : visM < 500 ? 'All clear · fog ahead' : 'All clear'}
        </p>
        <p key={brake ? 'b' : warn ? 'w' : stoppedSafely ? 's' : 'c'} className="in" style={{ margin: '6px 0 0', textAlign: 'center', fontSize: brake || warn ? 56 : 44, lineHeight: 0.95, fontWeight: 700, letterSpacing: '-.045em' }}>
          {stoppedSafely ? 'Stopped safely' : brake ? 'BRAKE NOW' : warn ? 'SLOW DOWN' : 'Drive safe'}
        </p>

        <div style={{ position: 'relative', margin: '12px auto 0', width: 200, height: 200 }}>
          <Ticks size={200} frac={frac} on={tickOn} off={tickOff} />
          <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
            <span className="num" style={{ fontSize: bigSize, lineHeight: 0.9 }}>{bigNum}</span>
            <span style={{ marginTop: 10, fontSize: 14, fontWeight: 600, opacity: 0.7 }}>{alert && !stoppedSafely ? 'metres to the hazard' : 'km/h'}</span>
          </div>
        </div>

        <p className="hi" style={{ margin: '10px 0 0', textAlign: 'center', fontSize: 17, lineHeight: 1.4, fontWeight: 600, minHeight: 48 }}>{message}</p>

        <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 10 }}>
          <label style={{ padding: '14px 16px', borderRadius: 20, background: cardBg, cursor: 'pointer' }}>
            <p style={{ margin: 0, fontSize: 13, fontWeight: 500, opacity: 0.7 }}>Visibility</p>
            <p className="num" style={{ margin: '6px 0 0', fontSize: 30, lineHeight: 1 }}>{visM >= 2000 ? '2+' : visM}<span style={{ fontSize: 15, opacity: 0.6, letterSpacing: '-.02em' }}> {visM >= 2000 ? 'km' : 'm'}</span></p>
            <p style={{ margin: '6px 0 0', fontSize: 12, fontWeight: 600, color: brake ? '#FFFFFF' : warn ? '#16130F' : '#7A4A00' }}>{fogBusy ? 'Reading fog…' : fogInfo || mode === 'gps' ? fogSrc : `${fogSrc} · tap for photo`}</p>
            <input type="file" accept="image/*" capture="environment" onChange={onFogPhoto} style={{ display: 'none' }} />
          </label>
          <div style={{ padding: '14px 16px', borderRadius: 20, background: cardBg }}>
            <p style={{ margin: 0, fontSize: 13, fontWeight: 500, opacity: 0.7 }}>Safe speed</p>
            <p className="num" style={{ margin: '6px 0 0', fontSize: 30, lineHeight: 1 }}>{alert ? Math.min(alert.safeSpeedKmh, safe) : safe}<span style={{ fontSize: 15, opacity: 0.6, letterSpacing: '-.02em' }}> km/h</span></p>
            <p style={{ margin: '6px 0 0', fontSize: 12, fontWeight: 600, color: brake ? '#FFFFFF' : speed > safe ? (warn ? '#16130F' : '#B8321A') : '#1E8A5A' }}>You: {speed} km/h{speed <= safe ? ' · good' : ''}</p>
          </div>
        </div>

        <div style={{ marginTop: 10, padding: 10, borderRadius: 20, background: cardBg }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button onClick={onMic} aria-label="Ask the co-pilot by voice" style={{ width: 38, height: 38, borderRadius: '50%', border: 0, background: brake ? '#FFFFFF' : '#16130F', color: brake ? '#B8321A' : '#FFFFFF', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
            </button>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p className="hi" style={{ margin: 0, fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{listening ? (hi ? 'सुन रहे हैं…' : 'Listening…') : chat?.q ? `“${chat.q}”` : (hi ? 'कुछ भी पूछिए' : 'Ask the co-pilot')}</p>
              <p className="hi" style={{ margin: '2px 0 0', fontSize: 13, opacity: 0.75, lineHeight: 1.35 }}>{chat ? chat.a : hi ? 'कोहरा, स्पीड या अस्पताल के बारे में' : 'About fog, speed or hospitals'}{chat?.src ? <span style={{ fontSize: 11, opacity: 0.7 }}> · {chat.src}</span> : null}</p>
            </div>
            {listening && <div aria-hidden="true" style={{ display: 'flex', gap: 2, alignItems: 'center', height: 20 }}>{[0, 0.15, 0.3, 0.45, 0.6, 0.75].map((d) => <span key={d} className="bar" style={{ width: 3, height: 20, borderRadius: 2, background: brake ? '#FFFFFF' : '#16130F', animationDelay: `${d}s` }} />)}</div>}
          </div>
          <div style={{ marginTop: 8, display: 'flex', gap: 6, overflowX: 'auto', scrollbarWidth: 'none' }}>
            {questions.map((q) => <button key={q} className="hi" onClick={() => ask(q)} style={{ height: 30, padding: '0 10px', borderRadius: 999, border: `1px solid ${brake ? 'rgba(255,255,255,.35)' : 'rgba(22,19,15,.12)'}`, background: 'transparent', fontSize: 12, fontWeight: 600, color: fg, whiteSpace: 'nowrap', flex: 'none' }}>{q}</button>)}
          </div>
        </div>

        <div style={{ marginTop: 'auto', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {mode === 'demo' && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, fontWeight: 600, opacity: 0.85 }}>
              Speed
              <input type="range" min={0} max={100} step={5} value={demoSpeed} onChange={(e) => setDemoSpeed(Number(e.target.value))} style={{ flex: 1, accentColor: brake ? '#FFFFFF' : '#16130F' }} aria-label="Demo speed" />
              <span className="num" style={{ width: 70, textAlign: 'right', letterSpacing: '-.02em' }}>{demoSpeed} km/h</span>
            </label>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 10 }}>
            <button className="btn" onClick={hardBrake} style={{ height: 56, background: brake ? '#FFFFFF' : '#E5482A', color: brake ? '#B8321A' : '#FFFFFF' }}>Hard brake</button>
            <button className="btn" onClick={driveOn} style={{ height: 56, background: ghostBg, color: fg, border: `1px solid ${brake ? 'rgba(255,255,255,.35)' : 'rgba(22,19,15,.12)'}` }}>Drive on</button>
          </div>
          <button onClick={triggerCrash} style={{ height: 36, border: 0, background: 'transparent', fontSize: 14, fontWeight: 600, opacity: 0.75, color: fg }}>Simulate crash</button>
        </div>

        {sent && <p className="in" style={{ position: 'absolute', left: 20, right: 20, bottom: 150, margin: 0, padding: '10px 14px', borderRadius: 999, background: '#16130F', color: '#FFFFFF', fontSize: 13, fontWeight: 600, textAlign: 'center', boxShadow: '0 12px 30px rgba(22,19,15,.25)' }}>{sent}</p>}
      </main>

      {crash && <SosScreen crash={crash} lang={lang} onOk={imOk} onSend={sendSos} />}
    </div>
  );
}

function SosScreen({ crash, lang, onOk, onSend }: { crash: Crash; lang: Lang; onOk: () => void; onSend: () => void }) {
  const left = Math.max(0, Math.ceil(SOS_COUNTDOWN_S - (Date.now() - crash.at) / 1000));
  const hi = lang === 'hi';
  return (
    <div role="alertdialog" aria-label="Crash detected" className="in" style={{ position: 'fixed', inset: 0, zIndex: 50, background: '#16130F', color: '#FFFFFF', overflowY: 'auto' }}>
      <div style={{ minHeight: '100dvh', maxWidth: 480, margin: '0 auto', padding: '44px 24px 24px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
        {!crash.sosSent ? (
          <>
            <p className="label" style={{ margin: 0, color: '#F4A81D' }}>Crash detected</p>
            <h1 className="hi" style={{ margin: '12px 0 0', fontSize: 40, lineHeight: 1.1, fontWeight: 600, letterSpacing: '-.02em' }}>{hi ? 'क्या आप ठीक हैं?' : 'Are you OK?'}</h1>
            <p style={{ margin: '8px 0 0', fontSize: 15, color: '#C9C1B6' }}>{hi ? 'Are you OK? ' : ''}Help is sent when the count ends.</p>
            <div style={{ position: 'relative', marginTop: 28, width: 236, height: 236 }}>
              <Ticks size={236} frac={left / SOS_COUNTDOWN_S} on="#E5482A" off="rgba(242,237,230,.18)" />
              <span className="num" style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 96 }}>{left}</span>
            </div>
            <p style={{ margin: '20px 0 0', fontSize: 14, lineHeight: 1.5, color: '#C9C1B6' }}>Vehicles behind you are already warned. Next, your km and the nearest hospital, {crash.hospital}, go to the control room.</p>
            <button className="btn hi" onClick={onOk} style={{ marginTop: 'auto', width: '100%', height: 64, background: '#FFFFFF', color: '#16130F', fontSize: 20 }}>मैं ठीक हूँ · I&apos;m OK</button>
            <button className="btn" onClick={onSend} style={{ marginTop: 10, width: '100%', height: 56, background: '#E5482A', color: '#FFFFFF' }}>Send help now</button>
          </>
        ) : (
          <>
            <p className="label" style={{ margin: 0, color: '#1E8A5A' }}>SOS sent</p>
            <h1 style={{ margin: '12px 0 0', fontSize: 44, lineHeight: 1.02, fontWeight: 600, letterSpacing: '-.04em' }}><span style={{ color: '#A39A8E' }}>Help is</span><br />on the way.</h1>
            <div style={{ marginTop: 28, width: '100%', padding: 18, borderRadius: 24, background: 'rgba(255,255,255,.08)', textAlign: 'left' }}>
              <p style={{ margin: 0, fontSize: 13, color: '#C9C1B6' }}>Nearest hospital</p>
              <p style={{ margin: '4px 0 0', fontSize: 20, fontWeight: 600, letterSpacing: '-.02em' }}>{crash.hospital}</p>
              <p style={{ margin: '4px 0 0', fontSize: 14, color: '#C9C1B6' }}>about {crash.distanceKm} km away · vehicles behind you have been warned</p>
            </div>
            <a className="btn" href={`tel:${EMERGENCY.all}`} style={{ marginTop: 'auto', width: '100%', height: 60, background: '#E5482A', color: '#FFFFFF', fontSize: 18 }}>Call {EMERGENCY.all}</a>
            <a className="btn" href={`tel:${EMERGENCY.highway}`} style={{ marginTop: 10, width: '100%', height: 52, background: 'rgba(255,255,255,.12)', color: '#FFFFFF' }}>Highway helpline {EMERGENCY.highway}</a>
            <button onClick={onOk} style={{ marginTop: 10, height: 40, border: 0, background: 'transparent', color: '#C9C1B6', fontSize: 14, fontWeight: 600 }}>Close</button>
          </>
        )}
      </div>
    </div>
  );
}

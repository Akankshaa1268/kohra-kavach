'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { YAMUNA, PROFILES, EMERGENCY, pointAtChainage, snapToRoad, kmLabel, safeSpeedKmh, isHardBrake, isCrashSpike, nearestHospital, type Alert, type VehicleType } from '@kk/core';
import { connectIot, newId, type IotConnection } from '@/lib/iot';
import { beep, unlockAudio, vibrate } from '@/lib/alarm';
import { loadConfig } from '@/lib/config';
import { readFog, askCopilot, listen, say, type FogReading, type CopilotContext } from '@/lib/ai';

type Mode = 'demo' | 'gps';
type Lang = 'hi' | 'en';
const DEFAULT_VISIBILITY_M = 40; // until a fog reading arrives
const ALERT_HOLD_MS = 12000;
const SOS_COUNTDOWN_S = 10;
const TICK_S = 0.25;
const ICONS: Record<VehicleType, string> = {
  bike: 'M5.5 17.5a3 3 0 1 0 0-.01M18.5 17.5a3 3 0 1 0 0-.01M5.5 17.5 9 10h5l4.5 7.5M9 10l-1.5-3H5M14 10l1.5-3H18',
  car: 'M3 16v-3l2-5h14l2 5v3zM6.5 16.5a1.5 1.5 0 1 0 0-.01M17.5 16.5a1.5 1.5 0 1 0 0-.01M3 13h18',
  bus: 'M5 4h14v13H5zM5 11h14M8 20v-3M16 20v-3M8 14h.01M16 14h.01',
  truck: 'M2 6h11v10H2zM13 9h5l3 3.5V16h-8M6 18.5a1.5 1.5 0 1 0 0-.01M17 18.5a1.5 1.5 0 1 0 0-.01'
};

interface Pos { lat: number; lon: number; heading: number; speedKmh: number; chainageM: number }
interface LiveAlert extends Alert { receivedAt: number; chAt: number }
interface Crash { at: number; sosSent: boolean; cancelled: boolean; hospital: string; distanceKm: number }

export default function DrivePage() {
  const [phase, setPhase] = useState<'setup' | 'drive'>('setup');
  const [vtype, setVtype] = useState<VehicleType>('car');
  const [mode, setMode] = useState<Mode>('demo');
  const [lang, setLang] = useState<Lang>('hi');
  const [status, setStatus] = useState('idle');
  const [pos, setPos] = useState<Pos | null>(null);
  const [demoSpeed, setDemoSpeed] = useState(60);
  const [alert, setAlert] = useState<LiveAlert | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [crash, setCrash] = useState<Crash | null>(null);
  const [stoppedSafely, setStoppedSafely] = useState(false);
  const [visM, setVisM] = useState(DEFAULT_VISIBILITY_M);
  const [fogInfo, setFogInfo] = useState<FogReading | null>(null);
  const [fogBusy, setFogBusy] = useState(false);
  const [chat, setChat] = useState<{ q: string; a: string; src: string } | null>(null);
  const [listening, setListening] = useState(false);
  const [, setTick] = useState(0);

  const vid = useRef(newId('veh'));
  const conn = useRef<IotConnection | null>(null);
  const posRef = useRef<Pos | null>(null);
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
  const speedHist = useRef<{ t: number; v: number }[]>([]);
  const vtypeRef = useRef(vtype);
  const langRef = useRef(lang);
  vtypeRef.current = vtype;
  langRef.current = lang;
  demoSpeedRef.current = demoSpeed;
  alertRef.current = alert;
  crashRef.current = crash;

  const setPosition = (p: Pos) => { posRef.current = p; setPos(p); };

  const sendEvent = useCallback((kind: 'brake' | 'stop' | 'crash') => {
    const p = posRef.current;
    if (!p || !conn.current) return;
    const now = Date.now();
    if (kind !== 'crash' && now - lastBrakeAt.current < 8000) return;
    lastBrakeAt.current = now;
    conn.current.publish(`kk/events/${vid.current}`, { vid: vid.current, type: vtypeRef.current, kind, lat: p.lat, lon: p.lon, speedKmh: p.speedKmh, heading: p.heading, road: 'yamuna', ts: now });
    setSent(kind === 'crash' ? 'Crash reported · vehicles behind you are being warned' : kind === 'stop' ? 'You stopped · warning vehicles behind you' : 'Hard brake sent · warning vehicles behind you');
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
        const pt = pointAtChainage(YAMUNA, demoCh.current);
        setPosition({ lat: pt.lat, lon: pt.lon, heading: pt.bearing, speedKmh: v, chainageM: demoCh.current });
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
          conn.current.publish(`kk/telemetry/${vid.current}`, { vid: vid.current, type: vtypeRef.current, lat: p.lat, lon: p.lon, speedKmh: Math.round(p.speedKmh), heading: p.heading, road: 'yamuna', ts: now });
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

  // Real GPS mode.
  useEffect(() => {
    if (phase !== 'drive' || mode !== 'gps' || !navigator.geolocation) return;
    const w = navigator.geolocation.watchPosition((g) => {
      const speedKmh = (g.coords.speed ?? 0) * 3.6;
      const snap = snapToRoad(YAMUNA, g.coords.latitude, g.coords.longitude);
      setPosition({ lat: g.coords.latitude, lon: g.coords.longitude, heading: g.coords.heading ?? snap.bearing, speedKmh, chainageM: snap.chainageM });
      const now = Date.now();
      speedHist.current = [...speedHist.current.filter((s) => now - s.t < 2500), { t: now, v: speedKmh }];
      const drop = Math.max(...speedHist.current.map((s) => s.v)) - speedKmh;
      if (isHardBrake(0, drop) && speedKmh < 60) sendEvent('brake');
    }, () => setStatus('location denied'), { enableHighAccuracy: true, maximumAge: 0 });
    return () => navigator.geolocation.clearWatch(w);
  }, [phase, mode, sendEvent]);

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

  async function start() {
    unlockAudio();
    try { await (DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> }).requestPermission?.(); } catch { /* not iOS */ }
    try { await (navigator as Navigator & { wakeLock?: { request: (t: string) => Promise<unknown> } }).wakeLock?.request('screen'); } catch { /* optional */ }
    setPhase('drive');
    setStatus('connecting');
    if (mode === 'demo') {
      speedRef.current = demoSpeed;
      const pt = pointAtChainage(YAMUNA, demoCh.current);
      setPosition({ lat: pt.lat, lon: pt.lon, heading: pt.bearing, speedKmh: demoSpeed, chainageM: demoCh.current });
    }
    try {
      const c = await connectIot(vid.current, setStatus);
      conn.current = c;
      c.client.subscribe(`kk/alerts/${vid.current}`, { qos: 1 });
      c.client.on('message', (_t, buf) => {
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
      setVisM(r.visibilityM);
      setFogInfo(r);
      const p = posRef.current;
      conn.current?.publish('kk/fog/yamuna', { vid: vid.current, km: p ? kmLabel(p.chainageM) : '', chainageM: p?.chainageM ?? 0, lat: p?.lat, lon: p?.lon, visibilityM: r.visibilityM, level: r.level, source: r.source, ts: Date.now() });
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
    let hazardAhead: CopilotContext['hazardAhead'] = null;
    try {
      const cfg = await loadConfig();
      const st = await fetch(`${cfg.apiUrl}/state`).then((r) => r.json()) as { hazards?: { chainageM: number; dir: number; kind: string; sourceVid?: string }[] };
      const ahead = (st.hazards ?? [])
        .filter((h) => h.dir === 1 && h.sourceVid !== vid.current)
        .map((h) => ({ d: Math.round(h.chainageM - ch), kind: h.kind }))
        .filter((h) => h.d > 0 && h.d < 3000)
        .sort((a, b) => a.d - b.d)[0];
      if (ahead) hazardAhead = { distanceM: Math.round(ahead.d / 10) * 10, kind: ahead.kind };
    } catch { /* no state, answer without it */ }
    const near = nearestHospital(p?.lat ?? 27.4, p?.lon ?? 77.8);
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
    if (!stop) { setChat({ q: '🎙', a: lang === 'hi' ? 'यह ब्राउज़र आवाज़ नहीं सुन सकता। नीचे का सवाल चुनिए।' : 'This browser cannot listen. Tap a question instead.', src: '' }); return; }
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
      vid: vid.current, type: vtypeRef.current, km: kmLabel(p.chainageM), lat: p.lat, lon: p.lon, ts: Date.now(),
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

  if (phase === 'setup') {
    return (
      <main style={{ minHeight: '100dvh', maxWidth: 480, margin: '0 auto', padding: '24px 20px', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Link href="/" style={{ fontWeight: 600, fontSize: 18 }}>Kohra <span className="serif" style={{ color: 'var(--peach)' }}>Kavach</span></Link>
          <button className="pill" onClick={() => setLang(lang === 'hi' ? 'en' : 'hi')} aria-label="Change voice language">{lang === 'hi' ? 'हिंदी' : 'English'}</button>
        </div>
        <h1 style={{ margin: '28px 0 0', fontSize: 34, lineHeight: 1.02, letterSpacing: '-.04em' }}>What are you driving?</h1>
        <p style={{ margin: '10px 0 0', color: 'var(--mute)', lineHeight: 1.45 }}>Heavier vehicles need more room to stop, so they get warned earlier.</p>
        <div style={{ marginTop: 22, display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 10 }}>
          {(Object.keys(PROFILES) as VehicleType[]).map((t) => {
            const on = t === vtype;
            return (
              <button key={t} onClick={() => setVtype(t)} aria-pressed={on} className="card" style={{ textAlign: 'left', padding: 14, minHeight: 112, display: 'flex', flexDirection: 'column', gap: 8, borderColor: on ? 'var(--caution)' : undefined, background: on ? 'rgba(255,181,71,.08)' : undefined }}>
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke={on ? 'var(--caution)' : 'currentColor'} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[t]} /></svg>
                <span style={{ fontSize: 17, fontWeight: 600 }}>{PROFILES[t].label}</span>
                <span className="mono" style={{ fontSize: 11, color: 'var(--dim)' }}>Warned at {PROFILES[t].warnRangeM >= 1000 ? `${PROFILES[t].warnRangeM / 1000} km` : `${PROFILES[t].warnRangeM} m`}</span>
              </button>
            );
          })}
        </div>
        <div role="radiogroup" aria-label="Location source" style={{ marginTop: 16, padding: 5, borderRadius: 999, border: '1px solid var(--line2)', display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
          {(['demo', 'gps'] as Mode[]).map((m) => (
            <button key={m} role="radio" aria-checked={mode === m} onClick={() => setMode(m)} style={{ border: 0, borderRadius: 999, padding: 12, background: mode === m ? 'var(--fg)' : 'transparent', color: mode === m ? 'var(--bg)' : 'var(--mute)', fontWeight: mode === m ? 600 : 400 }}>{m === 'demo' ? 'Demo drive' : 'Real GPS'}</button>
          ))}
        </div>
        <p style={{ margin: '10px 4px 0', fontSize: 13, color: 'var(--dim)', lineHeight: 1.45 }}>
          {mode === 'demo' ? 'Puts you on the Yamuna Expressway at km 122.6, just behind the simulated traffic, driving towards Agra. Sensors still work.' : 'Uses your real location and speed.'}
        </p>
        <button className="btn btn-primary" onClick={start} style={{ marginTop: 'auto', minHeight: 60, fontSize: 17 }}>Start driving →</button>
        <p style={{ margin: '10px 0 0', textAlign: 'center', fontSize: 12, color: 'var(--dim)' }}>Never touch your phone while driving. Warnings are spoken.</p>
      </main>
    );
  }

  // ---------- Driving HUD ----------
  const speed = Math.round(pos?.speedKmh ?? 0);
  const safe = safeSpeedKmh(visM, vtype);
  const live = status === 'live';
  const elapsed = alert ? (Date.now() - alert.receivedAt) / 1000 : 0;
  void elapsed;
  const remaining = alert ? Math.max(0, Math.round(alert.distanceM - Math.abs((pos?.chainageM ?? alert.chAt) - alert.chAt))) : 0;
  const critical = alert?.severity === 'CRITICAL';
  const tone = stoppedSafely ? 'var(--clear)' : alert ? (critical ? 'var(--hazard)' : 'var(--caution)') : 'var(--clear)';
  const ringMax = alert ? Math.max(alert.distanceM, 1) : 100;
  const ringFrac = alert ? remaining / ringMax : Math.min(1, speed / 100);

  return (
    <main className={critical && !stoppedSafely ? 'flash' : undefined} style={{ minHeight: '100dvh', maxWidth: 480, margin: '0 auto', padding: '20px 18px 22px', display: 'flex', flexDirection: 'column', background: 'var(--bg)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <span className="pill" style={{ color: 'var(--caution)', borderColor: 'rgba(255,181,71,.35)' }}>{PROFILES[vtype].label.toUpperCase()}{mode === 'demo' ? ' · DEMO' : ''}</span>
        <span className="mono" style={{ fontSize: 12, color: live ? 'var(--clear)' : 'var(--caution)', display: 'flex', alignItems: 'center', gap: 6 }}>
          <span className={`dot ${live ? 'pulse' : ''}`} style={{ background: live ? 'var(--clear)' : 'var(--caution)' }} />{live ? 'LIVE' : status.toUpperCase()}
        </span>
      </div>
      <p style={{ margin: '14px 0 0', fontSize: 14, color: 'var(--mute)' }}>{YAMUNA.name} · {pos ? kmLabel(pos.chainageM) : '…'} → Agra</p>

      <p className="mono" style={{ margin: '18px 0 0', textAlign: 'center', fontSize: 13, letterSpacing: '.18em', color: tone }}>
        {stoppedSafely ? `STOPPED ${remaining} M BEFORE THE HAZARD` : alert ? (critical ? 'STOPPED VEHICLE AHEAD' : 'TRAFFIC BRAKING AHEAD') : 'ALL CLEAR'}
      </p>
      <h1 style={{ margin: '6px 0 0', textAlign: 'center', fontSize: alert ? 60 : 40, lineHeight: .92, fontWeight: 800, letterSpacing: '-.05em', color: alert ? tone : 'var(--fg)' }}>
        {stoppedSafely ? 'Stopped safely' : alert ? (critical ? 'BRAKE NOW' : 'SLOW DOWN') : 'Drive safe'}
      </h1>

      <div style={{ position: 'relative', margin: '20px auto 0', width: 230, height: 230 }}>
        <svg viewBox="0 0 230 230" width="230" height="230" aria-hidden="true" style={{ position: 'absolute', inset: 0 }}>
          <circle cx="115" cy="115" r="100" fill="none" stroke="#1a1f29" strokeWidth="12" />
          <circle cx="115" cy="115" r="100" fill="none" stroke={tone} strokeWidth="12" strokeLinecap="round" strokeDasharray="628" strokeDashoffset={628 * (1 - ringFrac)} transform="rotate(-90 115 115)" style={{ transition: 'stroke-dashoffset .3s' }} />
        </svg>
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
          <span style={{ fontSize: 80, fontWeight: 600, letterSpacing: '-.05em', lineHeight: 1 }}>{alert && !stoppedSafely ? remaining : speed}</span>
          <span className="mono" style={{ fontSize: 13, color: 'var(--mute)' }}>{alert && !stoppedSafely ? 'METRES TO HAZARD' : 'KM/H'}</span>
        </div>
      </div>

      {alert && (
        <p style={{ margin: '14px 0 0', textAlign: 'center', fontFamily: "'Noto Sans Devanagari', sans-serif", fontSize: 18, lineHeight: 1.45, color: 'var(--peach)' }}>
          {lang === 'hi' ? alert.messageHi : alert.messageEn}
        </p>
      )}

      <div style={{ marginTop: 18, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <div className="card" style={{ padding: '14px 16px' }}>
          <p className="mono" style={{ margin: 0, fontSize: 11, color: 'var(--dim)' }}>VISIBILITY</p>
          <p style={{ margin: '6px 0 0', fontSize: 30, fontWeight: 600 }}>{visM}<span style={{ fontSize: 15, color: 'var(--dim)' }}> m</span></p>
          <label className="mono" style={{ display: 'inline-block', marginTop: 6, fontSize: 11, color: 'var(--peach)', cursor: 'pointer' }}>
            {fogBusy ? 'reading fog…' : fogInfo ? `${fogInfo.source === 'bedrock' ? 'AI · Bedrock' : 'on-device'} · ${fogInfo.level}` : 'Read fog from photo'}
            <input type="file" accept="image/*" capture="environment" onChange={onFogPhoto} style={{ display: 'none' }} />
          </label>
        </div>
        <div className="card" style={{ padding: '14px 16px' }}>
          <p className="mono" style={{ margin: 0, fontSize: 11, color: 'var(--dim)' }}>SAFE SPEED</p>
          <p style={{ margin: '6px 0 0', fontSize: 30, fontWeight: 600, color: 'var(--clear)' }}>{alert ? alert.safeSpeedKmh : safe}<span style={{ fontSize: 15, color: 'var(--dim)' }}> km/h</span></p>
          {speed > safe && <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--hazard)' }}>You: {speed} km/h</p>}
        </div>
      </div>

      {sent && <p className="pill" style={{ marginTop: 12, alignSelf: 'center', color: 'var(--clear)' }}>{sent}</p>}

      <div className="card" style={{ marginTop: 12, padding: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn" onClick={onMic} aria-label="Ask the co-pilot by voice" style={{ minHeight: 40, padding: '0 14px', borderColor: listening ? 'var(--clear)' : undefined, color: listening ? 'var(--clear)' : undefined }}>
            {listening ? '● listening' : '🎙 Ask'}
          </button>
          {(lang === 'hi' ? ['कितना कोहरा है आगे?', 'मेरी सुरक्षित स्पीड?', 'नज़दीकी अस्पताल?'] : ['How foggy is it?', 'My safe speed?', 'Nearest hospital?']).map((q) => (
            <button key={q} className="pill" onClick={() => ask(q)} style={{ fontFamily: "'Noto Sans Devanagari', var(--mono)", fontSize: 12 }}>{q}</button>
          ))}
        </div>
        {chat && (
          <div style={{ marginTop: 10, fontFamily: "'Noto Sans Devanagari', var(--sans)", fontSize: 14, lineHeight: 1.45 }}>
            <p style={{ margin: 0, color: 'var(--mute)' }}>“{chat.q}”</p>
            <p style={{ margin: '4px 0 0', color: 'var(--fg)' }}>{chat.a} <span className="mono" style={{ fontSize: 10, color: 'var(--dim)' }}>{chat.src}</span></p>
          </div>
        )}
      </div>

      <div style={{ marginTop: 'auto', paddingTop: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {mode === 'demo' && (
          <div className="card" style={{ padding: 14 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 14, color: 'var(--mute)' }}>
              Speed
              <input type="range" min={0} max={100} step={5} value={demoSpeed} onChange={(e) => setDemoSpeed(Number(e.target.value))} style={{ flex: 1, accentColor: 'var(--peach)' }} aria-label="Demo speed" />
              <span className="mono" style={{ color: 'var(--fg)', width: 64, textAlign: 'right' }}>{demoSpeed} km/h</span>
            </label>
          </div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <button className="btn btn-danger" style={{ minHeight: 56 }} onClick={hardBrake}>Hard brake</button>
          <button className="btn" style={{ minHeight: 56 }} onClick={driveOn}>Drive on</button>
        </div>
        <button className="btn" style={{ minHeight: 44, fontSize: 14, color: 'var(--mute)' }} onClick={triggerCrash}>Simulate crash</button>
        <p className="mono" style={{ margin: 0, textAlign: 'center', fontSize: 11, color: 'var(--dim)' }}>id {vid.current}</p>
      </div>
      {crash && (
        <div role="alertdialog" aria-label="Crash detected" style={{ position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(4,6,10,.94)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div style={{ width: '100%', maxWidth: 420, textAlign: 'center' }}>
            {!crash.sosSent ? (
              <>
                <p className="mono" style={{ margin: 0, fontSize: 13, letterSpacing: '.18em', color: 'var(--hazard)' }}>CRASH DETECTED</p>
                <h1 style={{ margin: '8px 0 0', fontSize: 46, lineHeight: 1, fontWeight: 800, letterSpacing: '-.04em' }}>{lang === 'hi' ? 'क्या आप ठीक हैं?' : 'Are you OK?'}</h1>
                <p style={{ margin: '18px 0 0', fontSize: 96, fontWeight: 700, color: 'var(--hazard)', lineHeight: 1 }}>{Math.max(0, Math.ceil(SOS_COUNTDOWN_S - (Date.now() - crash.at) / 1000))}</p>
                <p style={{ margin: '8px 0 0', color: 'var(--mute)' }}>Sending SOS with your location to the control room and {crash.hospital}.</p>
                <button className="btn btn-primary" onClick={imOk} style={{ marginTop: 22, width: '100%', minHeight: 64, fontSize: 20 }}>{lang === 'hi' ? 'मैं ठीक हूँ' : "I'm OK"}</button>
                <button className="btn btn-danger" onClick={sendSos} style={{ marginTop: 10, width: '100%', minHeight: 52 }}>Send help now</button>
              </>
            ) : (
              <>
                <p className="mono" style={{ margin: 0, fontSize: 13, letterSpacing: '.18em', color: 'var(--clear)' }}>SOS SENT</p>
                <h1 style={{ margin: '8px 0 0', fontSize: 40, lineHeight: 1.05, fontWeight: 800, letterSpacing: '-.04em' }}>Help is on the way</h1>
                <p style={{ margin: '14px 0 0', color: 'var(--mute)', lineHeight: 1.5 }}>Nearest hospital: <b style={{ color: 'var(--fg)' }}>{crash.hospital}</b>, about {crash.distanceKm} km away. Vehicles behind you have been warned.</p>
                <a className="btn btn-danger" href={`tel:${EMERGENCY.all}`} style={{ marginTop: 22, width: '100%', minHeight: 60, fontSize: 18 }}>Call {EMERGENCY.all}</a>
                <a className="btn" href={`tel:${EMERGENCY.highway}`} style={{ marginTop: 10, width: '100%', minHeight: 50 }}>Highway helpline {EMERGENCY.highway}</a>
                <button className="btn" onClick={imOk} style={{ marginTop: 10, width: '100%', minHeight: 44, color: 'var(--mute)' }}>Close</button>
              </>
            )}
          </div>
        </div>
      )}
    </main>
  );
}

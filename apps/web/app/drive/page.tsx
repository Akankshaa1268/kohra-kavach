'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { YAMUNA, PROFILES, pointAtChainage, snapToRoad, kmLabel, safeSpeedKmh, isHardBrake, type Alert, type VehicleType } from '@kk/core';
import { connectIot, newId, type IotConnection } from '@/lib/iot';
import { beep, speak, unlockAudio, vibrate } from '@/lib/alarm';

type Mode = 'demo' | 'gps';
type Lang = 'hi' | 'en';
const VISIBILITY_M = 40; // Day 3: replaced by the AI fog reading
const ALERT_HOLD_MS = 12000;
const ICONS: Record<VehicleType, string> = {
  bike: 'M5.5 17.5a3 3 0 1 0 0-.01M18.5 17.5a3 3 0 1 0 0-.01M5.5 17.5 9 10h5l4.5 7.5M9 10l-1.5-3H5M14 10l1.5-3H18',
  car: 'M3 16v-3l2-5h14l2 5v3zM6.5 16.5a1.5 1.5 0 1 0 0-.01M17.5 16.5a1.5 1.5 0 1 0 0-.01M3 13h18',
  bus: 'M5 4h14v13H5zM5 11h14M8 20v-3M16 20v-3M8 14h.01M16 14h.01',
  truck: 'M2 6h11v10H2zM13 9h5l3 3.5V16h-8M6 18.5a1.5 1.5 0 1 0 0-.01M17 18.5a1.5 1.5 0 1 0 0-.01'
};

interface Pos { lat: number; lon: number; heading: number; speedKmh: number; chainageM: number }
interface LiveAlert extends Alert { receivedAt: number }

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
  const [, setTick] = useState(0);

  const vid = useRef(newId('veh'));
  const conn = useRef<IotConnection | null>(null);
  const posRef = useRef<Pos | null>(null);
  const demoCh = useRef(118000);
  const demoSpeedRef = useRef(60);
  const lastBrakeAt = useRef(0);
  const speedHist = useRef<{ t: number; v: number }[]>([]);
  const vtypeRef = useRef(vtype);
  const langRef = useRef(lang);
  vtypeRef.current = vtype;
  langRef.current = lang;
  demoSpeedRef.current = demoSpeed;

  const setPosition = (p: Pos) => { posRef.current = p; setPos(p); };

  const sendEvent = useCallback((kind: 'brake' | 'stop' | 'crash') => {
    const p = posRef.current;
    if (!p || !conn.current) return;
    const now = Date.now();
    if (now - lastBrakeAt.current < 8000) return;
    lastBrakeAt.current = now;
    conn.current.publish(`kk/events/${vid.current}`, { vid: vid.current, type: vtypeRef.current, kind, lat: p.lat, lon: p.lon, speedKmh: p.speedKmh, heading: p.heading, road: 'yamuna', ts: now });
    setSent(kind === 'crash' ? 'Crash reported' : 'Hard brake sent · warning vehicles behind you');
    setTimeout(() => setSent(null), 4000);
  }, []);

  // Telemetry: once a second, publish where we are.
  useEffect(() => {
    if (phase !== 'drive') return;
    const id = setInterval(() => {
      if (mode === 'demo') {
        demoCh.current += demoSpeedRef.current / 3.6;
        const pt = pointAtChainage(YAMUNA, demoCh.current);
        setPosition({ lat: pt.lat, lon: pt.lon, heading: pt.bearing, speedKmh: demoSpeedRef.current, chainageM: demoCh.current });
      }
      const p = posRef.current;
      if (p && conn.current) {
        conn.current.publish(`kk/telemetry/${vid.current}`, { vid: vid.current, type: vtypeRef.current, lat: p.lat, lon: p.lon, speedKmh: Math.round(p.speedKmh), heading: p.heading, road: 'yamuna', ts: Date.now() });
      }
      setAlert((a) => (a && Date.now() - a.receivedAt > ALERT_HOLD_MS ? null : a));
    }, 1000);
    return () => clearInterval(id);
  }, [phase, mode]);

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
      if (isHardBrake(mag)) { since ||= now; if (now - since >= 500) { sendEvent('brake'); since = 0; } } else since = 0;
    };
    window.addEventListener('devicemotion', onMotion);
    return () => window.removeEventListener('devicemotion', onMotion);
  }, [phase, sendEvent]);

  useEffect(() => () => conn.current?.close(), []);

  async function start() {
    unlockAudio();
    try { await (DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> }).requestPermission?.(); } catch { /* not iOS */ }
    try { await (navigator as Navigator & { wakeLock?: { request: (t: string) => Promise<unknown> } }).wakeLock?.request('screen'); } catch { /* optional */ }
    setPhase('drive');
    setStatus('connecting');
    if (mode === 'demo') {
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
          setAlert({ ...a, receivedAt: Date.now() });
          vibrate();
          beep(a.severity === 'CRITICAL' ? 3 : 2, a.severity === 'CRITICAL' ? 880 : 660);
          speak(langRef.current === 'hi' ? a.messageHi : a.messageEn, langRef.current);
        } catch { /* ignore */ }
      });
    } catch (e) {
      setStatus(`error: ${(e as Error).message}`);
    }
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
          {mode === 'demo' ? 'Puts you on the Yamuna Expressway at km 118, driving towards Agra. Sensors still work.' : 'Uses your real location and speed.'}
        </p>
        <button className="btn btn-primary" onClick={start} style={{ marginTop: 'auto', minHeight: 60, fontSize: 17 }}>Start driving →</button>
        <p style={{ margin: '10px 0 0', textAlign: 'center', fontSize: 12, color: 'var(--dim)' }}>Never touch your phone while driving. Warnings are spoken.</p>
      </main>
    );
  }

  // ---------- Driving HUD ----------
  const speed = Math.round(pos?.speedKmh ?? 0);
  const safe = safeSpeedKmh(VISIBILITY_M, vtype);
  const live = status === 'live';
  const elapsed = alert ? (Date.now() - alert.receivedAt) / 1000 : 0;
  const remaining = alert ? Math.max(0, Math.round(alert.distanceM - ((pos?.speedKmh ?? 0) / 3.6) * elapsed)) : 0;
  const critical = alert?.severity === 'CRITICAL';
  const tone = alert ? (critical ? 'var(--hazard)' : 'var(--caution)') : 'var(--clear)';
  const ringMax = alert ? Math.max(alert.distanceM, 1) : 100;
  const ringFrac = alert ? remaining / ringMax : Math.min(1, speed / 100);

  return (
    <main className={critical ? 'flash' : undefined} style={{ minHeight: '100dvh', maxWidth: 480, margin: '0 auto', padding: '20px 18px 22px', display: 'flex', flexDirection: 'column', background: 'var(--bg)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <span className="pill" style={{ color: 'var(--caution)', borderColor: 'rgba(255,181,71,.35)' }}>{PROFILES[vtype].label.toUpperCase()}{mode === 'demo' ? ' · DEMO' : ''}</span>
        <span className="mono" style={{ fontSize: 12, color: live ? 'var(--clear)' : 'var(--caution)', display: 'flex', alignItems: 'center', gap: 6 }}>
          <span className={`dot ${live ? 'pulse' : ''}`} style={{ background: live ? 'var(--clear)' : 'var(--caution)' }} />{live ? 'LIVE' : status.toUpperCase()}
        </span>
      </div>
      <p style={{ margin: '14px 0 0', fontSize: 14, color: 'var(--mute)' }}>{YAMUNA.name} · {pos ? kmLabel(pos.chainageM) : '…'} → Agra</p>

      <p className="mono" style={{ margin: '18px 0 0', textAlign: 'center', fontSize: 13, letterSpacing: '.18em', color: tone }}>
        {alert ? (critical ? 'STOPPED VEHICLE AHEAD' : 'TRAFFIC BRAKING AHEAD') : 'ALL CLEAR'}
      </p>
      <h1 style={{ margin: '6px 0 0', textAlign: 'center', fontSize: alert ? 60 : 40, lineHeight: .92, fontWeight: 800, letterSpacing: '-.05em', color: alert ? tone : 'var(--fg)' }}>
        {alert ? (critical ? 'BRAKE NOW' : 'SLOW DOWN') : 'Drive safe'}
      </h1>

      <div style={{ position: 'relative', margin: '20px auto 0', width: 230, height: 230 }}>
        <svg viewBox="0 0 230 230" width="230" height="230" aria-hidden="true" style={{ position: 'absolute', inset: 0 }}>
          <circle cx="115" cy="115" r="100" fill="none" stroke="#1a1f29" strokeWidth="12" />
          <circle cx="115" cy="115" r="100" fill="none" stroke={tone} strokeWidth="12" strokeLinecap="round" strokeDasharray="628" strokeDashoffset={628 * (1 - ringFrac)} transform="rotate(-90 115 115)" style={{ transition: 'stroke-dashoffset .3s' }} />
        </svg>
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
          <span style={{ fontSize: 80, fontWeight: 600, letterSpacing: '-.05em', lineHeight: 1 }}>{alert ? remaining : speed}</span>
          <span className="mono" style={{ fontSize: 13, color: 'var(--mute)' }}>{alert ? 'METRES' : 'KM/H'}</span>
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
          <p style={{ margin: '6px 0 0', fontSize: 30, fontWeight: 600 }}>{VISIBILITY_M}<span style={{ fontSize: 15, color: 'var(--dim)' }}> m</span></p>
        </div>
        <div className="card" style={{ padding: '14px 16px' }}>
          <p className="mono" style={{ margin: 0, fontSize: 11, color: 'var(--dim)' }}>SAFE SPEED</p>
          <p style={{ margin: '6px 0 0', fontSize: 30, fontWeight: 600, color: 'var(--clear)' }}>{alert ? alert.safeSpeedKmh : safe}<span style={{ fontSize: 15, color: 'var(--dim)' }}> km/h</span></p>
          {speed > safe && <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--hazard)' }}>You: {speed} km/h</p>}
        </div>
      </div>

      {sent && <p className="pill" style={{ marginTop: 12, alignSelf: 'center', color: 'var(--clear)' }}>{sent}</p>}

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
          <button className="btn btn-danger" style={{ minHeight: 56 }} onClick={() => { lastBrakeAt.current = 0; setDemoSpeed(0); sendEvent('brake'); }}>Hard brake</button>
          <button className="btn" style={{ minHeight: 56 }} onClick={() => setDemoSpeed(60)}>Drive on</button>
        </div>
        <p className="mono" style={{ margin: 0, textAlign: 'center', fontSize: 11, color: 'var(--dim)' }}>id {vid.current}</p>
      </div>
    </main>
  );
}

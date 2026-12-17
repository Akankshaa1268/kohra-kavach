'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import './landing.css';

/* ---------- static art for the hero (fog lines, specks, sonar rings) ---------- */
function useHeroArt() {
  return useMemo(() => {
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const fog: { d: string; w: string; o: string }[] = [];
    const N = 54;
    for (let i = 0; i < N; i++) {
      const t = i / (N - 1);
      const base = 372 + Math.pow(t, 1.6) * 440;
      const amp = 4 + t * 46;
      const ph = i * 0.37, ph2 = i * 0.91;
      let d = '';
      for (let x = -60; x <= 1500; x += 24) {
        const valley = -Math.exp(-Math.pow((x - 720) / 180, 2)) * (6 + t * 30);
        const hills = Math.sin(x * 0.0042 + ph) * amp + Math.sin(x * 0.011 + ph2) * amp * 0.35;
        const y = base + hills * (0.6 + 0.4 * Math.abs(x - 720) / 720) + valley;
        d += (x === -60 ? 'M' : 'L') + x + ' ' + y.toFixed(1) + ' ';
      }
      fog.push({ d, w: (0.6 + t * 0.6).toFixed(2), o: (0.85 - t * 0.7).toFixed(2) });
    }
    const specks = Array.from({ length: 70 }, () => ({ x: +(rnd() * 1440).toFixed(0), y: +(rnd() * 330).toFixed(0), r: +(0.6 + rnd() * 1.2).toFixed(1), d: (rnd() * 3).toFixed(2) }));
    const rings = [1, 2, 3, 4, 5, 6].map((k) => ({ rx: 60 + k * 90, ry: 12 + k * 14, d: (k * 0.6).toFixed(1), dash: k % 2 ? '2 6' : undefined }));
    return { fogA: fog.filter((_, i) => i % 3 === 0), fogB: fog.filter((_, i) => i % 3 === 1), fogC: fog.filter((_, i) => i % 3 === 2), specks, rings };
  }, []);
}

type Fog = { d: string; w: string; o: string }[];
const FogLines = ({ lines, cls }: { lines: Fog; cls: string }) => (
  <g className={cls}>{lines.map((f, i) => <path key={i} d={f.d} fill="none" stroke="url(#v0Fog)" strokeWidth={f.w} opacity={f.o} />)}</g>
);

function GlowDefs() {
  return (
    <defs>
      <radialGradient id="v0Glow" cx="720" cy="372" r="560" gradientUnits="userSpaceOnUse">
        <stop offset="0" style={{ stopColor: 'var(--hazard)', stopOpacity: 0.5 }} />
        <stop offset=".35" style={{ stopColor: 'var(--glowMid)', stopOpacity: 0.35 }} />
        <stop offset="1" style={{ stopColor: 'var(--bg)', stopOpacity: 0 }} />
      </radialGradient>
      <linearGradient id="v0Fog" x1="0" y1="0" x2="1440" y2="0" gradientUnits="userSpaceOnUse">
        <stop offset="0" style={{ stopColor: 'var(--fogDeep)' }} />
        <stop offset=".32" style={{ stopColor: 'var(--fog)' }} />
        <stop offset=".46" style={{ stopColor: 'var(--caution)' }} />
        <stop offset=".5" style={{ stopColor: 'var(--hazard)' }} />
        <stop offset=".54" style={{ stopColor: 'var(--caution)' }} />
        <stop offset=".68" style={{ stopColor: 'var(--fog)' }} />
        <stop offset="1" style={{ stopColor: 'var(--fogDeep)' }} />
      </linearGradient>
    </defs>
  );
}

/* ---------- the looping road demo ---------- */
const VEHICLES = [
  { id: 'lead', lane: 1, start: 60, k: 't' },
  { id: 'you', lane: 1, start: 40, k: 'c' },
  { id: 'b1', lane: 0, start: 48, k: 'b' },
  { id: 'c2', lane: 2, start: 36, k: 'c' },
  { id: 'c3', lane: 1, start: 22, k: 'c' },
  { id: 't2', lane: 2, start: 14, k: 't' },
  { id: 'c4', lane: 0, start: 10, k: 'c' }
];
const STAGES: [string, string][] = [['Cruising in fog', 'clear'], ['Hard brake detected', 'hazard'], ['AWS finds 6 vehicles behind', 'caution'], ['Warnings delivered in milliseconds', 'hazard'], ['Everyone stopped · 0 crashes', 'clear']];
const STEP_TEXT = ['Cruising at 60 km/h in 40 m fog', 'Truck brakes hard at km 126.8', 'IoT Core and Lambda find who is behind', 'Each phone gets its own warning', 'Everyone stops in time'];

function useTick(ms: number) {
  const [tick, setTick] = useState(0);
  useEffect(() => { const id = setInterval(() => setTick((t) => t + 1), ms); return () => clearInterval(id); }, [ms]);
  return tick;
}

function RoadDemo() {
  const tick = useTick(100);
  const phase = Math.floor(tick / 7) % 14;
  const reset = phase === 0;
  const cruise = 2.2;
  const decel = [2.2, 1.6, 1.0, 0.5, 0.15, 0];
  const posAt = (start: number, isLead: boolean) => {
    let x = start;
    for (let p = 1; p <= phase; p++) {
      if (p <= 4) x += cruise;
      else if (isLead) x += 0;
      else if (p >= 6) x += decel[Math.min(p - 6, decel.length - 1)];
      else x += cruise;
    }
    return x;
  };
  const leadX = posAt(60, true);
  const braking = phase >= 4 && phase <= 12;
  const warned = phase >= 5 && phase <= 12;
  const done = phase === 13;
  const laneTop = [18, 50, 82];
  const cars = VEHICLES.map((v) => {
    const isLead = v.id === 'lead';
    const x = posAt(v.start, isLead);
    const gapM = Math.max(0, Math.round((leadX - x) * 20));
    const w = v.k === 't' ? 64 : v.k === 'b' ? 56 : 38;
    let color = v.k === 't' ? '#ffb547' : v.k === 'b' ? '#6f8cff' : '#b9c7d8';
    let glow = 'none', label = '', labelBg = '';
    if (isLead && braking) { color = '#ff4a3d'; glow = '0 0 24px rgba(255,74,61,.75)'; label = 'HARD BRAKE'; labelBg = '#ff4a3d'; }
    if (!isLead && warned) {
      const crit = gapM < 420;
      label = (crit ? 'BRAKE NOW ' : 'SLOW DOWN ') + gapM + ' m'; labelBg = crit ? '#e5392c' : '#c77a00';
      glow = crit ? '0 0 18px rgba(255,74,61,.55)' : '0 0 14px rgba(255,181,71,.5)';
      if (v.id === 'you') label = 'YOU · ' + label;
    }
    if (done) { label = isLead ? '' : 'stopped safely'; labelBg = '#13916b'; glow = 'none'; if (isLead) color = '#ff4a3d'; }
    return { id: v.id, isLead, x, top: laneTop[v.lane], w, color, glow, label, labelBg };
  });
  const youGap = Math.max(0, Math.round((leadX - posAt(40, false)) * 20));
  const stage = phase < 4 ? 0 : phase === 4 ? 1 : phase === 5 ? 2 : phase < 13 ? 3 : 4;
  const [stageLabel, stageTone] = STAGES[stage];
  const alert = warned;
  const laneState = phase >= 6 && phase <= 13 ? 'paused' : 'running';
  const lane = (top: string) => (
    <div className="v0-lane" style={{ position: 'absolute', left: 0, right: 0, top, height: 2, background: 'repeating-linear-gradient(90deg,var(--lane) 0 40px,transparent 40px 60px)', backgroundSize: '60px 2px', animationPlayState: laneState }} />
  );

  return (
    <section id="demo" style={{ maxWidth: 1160, margin: '0 auto', padding: '90px 24px 40px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'end', gap: 20, flexWrap: 'wrap' }}>
        <div>
          <p className="v0-kick">Live demo · runs on a loop</p>
          <h2 className="v0-h2" style={{ marginTop: 12 }}>Watch one brake <span className="ser">protect</span> everyone</h2>
        </div>
        <span className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '8px 14px', borderRadius: 999, border: '1px solid var(--line2)', fontSize: 12, color: `var(--${stageTone})` }}>
          <span className="v0-pulse" style={{ width: 7, height: 7, borderRadius: '50%', background: `var(--${stageTone})` }} />{stageLabel}
        </span>
      </div>
      <div style={{ marginTop: 32, display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'stretch' }}>
        <div className="v0-box" style={{ flex: '999 1 560px', minWidth: 0, borderRadius: 24, padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--dim)' }}><span>Yamuna Expressway · towards Agra →</span><span>visibility 40 m</span></div>
          <div role="img" aria-label="Top-down road: a truck brakes, and every vehicle behind it gets a warning and stops in time" style={{ position: 'relative', height: 310, borderRadius: 16, background: 'var(--road)', overflow: 'hidden' }}>
            {lane('33.3%')}
            {lane('66.6%')}
            {braking && <span className="v0-ripple" style={{ position: 'absolute', left: `${leadX + 2.4}%`, top: '50%', width: 90, height: 90, borderRadius: '50%', border: '2px solid var(--hazard)' }} />}
            {cars.map((c) => (
              <div key={c.id} style={{ position: 'absolute', left: `${c.x}%`, top: `${c.top}%`, width: c.w, height: 28, marginTop: -14, borderRadius: 8, background: c.color, boxShadow: c.glow, transition: reset ? 'none' : 'left .7s linear, background .3s, box-shadow .3s' }}>
                <span style={{ position: 'absolute', right: 3, top: 4, width: 5, height: 20, borderRadius: 2, background: 'rgba(255,255,255,.75)' }} />
                {c.label && (
                  <span className="mono" style={{ position: 'absolute', [c.isLead ? 'top' : 'bottom']: 34, left: '50%', transform: 'translateX(-50%)', whiteSpace: 'nowrap', padding: '4px 8px', borderRadius: 8, background: c.labelBg, color: '#fff', fontSize: 11, fontWeight: 500 }}>{c.label}</span>
                )}
              </div>
            ))}
            <div style={{ position: 'absolute', top: 0, bottom: 0, right: 0, width: '46%', background: 'linear-gradient(90deg,transparent,var(--veil) 60%)', pointerEvents: 'none' }} />
          </div>
          <ol style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 8 }}>
            {STEP_TEXT.map((text, i) => {
              const on = i === stage;
              const tone = STAGES[i][1];
              return (
                <li key={i} style={{ padding: '10px 12px', borderRadius: 12, border: `1px solid ${on ? `var(--${tone})` : 'var(--line2)'}`, background: on ? `color-mix(in srgb, var(--${tone}) 12%, transparent)` : 'transparent', transition: 'all .4s' }}>
                  <p className="mono" style={{ margin: 0, fontSize: 11, color: `var(--${tone})` }}>0{i + 1}</p>
                  <p style={{ margin: '4px 0 0', fontSize: 13, lineHeight: 1.35, color: on ? 'var(--fg)' : 'var(--dim)' }}>{text}</p>
                </li>
              );
            })}
          </ol>
        </div>
        <div style={{ flex: '1 1 280px', display: 'flex', justifyContent: 'center' }}>
          <div style={{ width: 280, height: 540, borderRadius: 44, background: '#05070b', padding: 10, border: '1px solid var(--line2)', boxShadow: '0 30px 70px rgba(0,0,0,.35)' }}>
            <div style={{ width: '100%', height: '100%', borderRadius: 36, padding: '22px 18px', display: 'flex', flexDirection: 'column', color: '#eef3f8', background: '#05070b', boxShadow: alert ? 'inset 0 0 0 3px #ff4a3d, inset 0 0 90px rgba(255,74,61,.45)' : 'inset 0 0 0 1px #1c2634', transition: 'box-shadow .4s' }}>
              <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}><span style={{ color: '#ffb547' }}>CAR · YOU</span><span style={{ color: '#49e3b5' }}>● LIVE</span></div>
              <p className="mono" style={{ margin: '26px 0 0', textAlign: 'center', fontSize: 11, letterSpacing: '.16em', color: done ? '#49e3b5' : alert ? '#ff8a7f' : '#ffb547' }}>{done ? 'ALL CLEAR' : alert ? 'STOPPED VEHICLE AHEAD' : 'FOG AHEAD'}</p>
              <p style={{ margin: '6px 0 0', textAlign: 'center', fontSize: 40, fontWeight: 700, letterSpacing: '-.04em', lineHeight: 0.95, color: done ? '#49e3b5' : alert ? '#ff4a3d' : '#eef3f8' }}>{done ? 'STOPPED' : alert ? 'BRAKE NOW' : 'ALL CLEAR'}</p>
              <div style={{ position: 'relative', margin: '22px auto 0', width: 170, height: 170 }}>
                <svg viewBox="0 0 170 170" width="170" height="170" aria-hidden="true" style={{ position: 'absolute', inset: 0 }}>
                  <circle cx="85" cy="85" r="74" fill="none" stroke="#1a1f29" strokeWidth="9" />
                  <circle cx="85" cy="85" r="74" fill="none" stroke={alert ? '#ff4a3d' : '#49e3b5'} strokeWidth="9" strokeLinecap="round" strokeDasharray="465" strokeDashoffset={alert ? Math.round(465 * (1 - Math.min(1, youGap / 500))) : 140} transform="rotate(-90 85 85)" style={{ transition: 'stroke-dashoffset .6s, stroke .4s' }} />
                </svg>
                <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                  <span style={{ fontSize: 58, fontWeight: 600, letterSpacing: '-.05em', lineHeight: 1 }}>{alert ? youGap : 60}</span>
                  <span className="mono" style={{ fontSize: 11, color: '#a9b5c4' }}>{alert ? 'METRES' : 'KM/H'}</span>
                </div>
              </div>
              <p style={{ margin: '16px 0 0', textAlign: 'center', fontFamily: "'Noto Sans Devanagari',sans-serif", fontSize: 14, lineHeight: 1.45, color: '#ffcf99', minHeight: 42 }}>{alert ? 'आगे गाड़ी रुकी है। ब्रेक लगाइए।' : 'आगे कोहरा है। धीरे चलिए।'}</p>
              <div style={{ marginTop: 'auto', display: 'flex', gap: 8 }}>
                <div style={{ flex: 1, padding: 10, borderRadius: 14, background: '#0b0f16', border: '1px solid #1c2634' }}><p className="mono" style={{ margin: 0, fontSize: 10, color: '#8b97a8' }}>VISIBILITY</p><p style={{ margin: '3px 0 0', fontSize: 20, fontWeight: 600 }}>40 m</p></div>
                <div style={{ flex: 1, padding: 10, borderRadius: 14, background: '#0b0f16', border: '1px solid #1c2634' }}><p className="mono" style={{ margin: 0, fontSize: 10, color: '#8b97a8' }}>SAFE SPEED</p><p style={{ margin: '3px 0 0', fontSize: 20, fontWeight: 600, color: '#49e3b5' }}>30</p></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------- count-up stats ---------- */
const indian = (n: number) => { const s = String(Math.round(n)); if (s.length <= 3) return s; const last3 = s.slice(-3); return s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3; };

function Stats() {
  const [k, setK] = useState(0);
  useEffect(() => {
    let t = 0;
    const id = setInterval(() => { t += 1; setK(Math.min(1, t / 22)); if (t >= 22) clearInterval(id); }, 100);
    return () => clearInterval(id);
  }, []);
  const e = 1 - Math.pow(1 - k, 3);
  const stats = [
    { big: indian(184769 * e), unit: '', text: 'road deaths in India in 2025, the highest ever', tone: 'fg' },
    { big: (25.9 * e).toFixed(1), unit: '%', text: 'of crashes were rear-end, the crash fog causes', tone: 'caution' },
    { big: (1.2 * e).toFixed(1), unit: ' km', text: 'early warning range for loaded trucks', tone: 'peach' },
    { big: String(Math.round(12 * (1 - e))), unit: ' crashes', text: 'in our fog simulator runs, every vehicle stopped in time', tone: 'clear' }
  ];
  return (
    <div style={{ marginTop: 48, display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,220px),1fr))', gap: 32, borderTop: '1px solid var(--line2)', paddingTop: 36 }}>
      {stats.map((s) => (
        <div key={s.text}>
          <p style={{ margin: 0, fontSize: 56, fontWeight: 600, letterSpacing: '-.045em', lineHeight: 1, color: `var(--${s.tone})`, fontVariantNumeric: 'tabular-nums' }}>{s.big}<span style={{ fontSize: 26, color: 'var(--dim)' }}>{s.unit}</span></p>
          <p style={{ margin: '10px 0 0', fontSize: 15, lineHeight: 1.5, color: 'var(--mute)' }}>{s.text}</p>
        </div>
      ))}
    </div>
  );
}

/* ---------- content ---------- */
const FACTS = [
  { big: '1,84,769', text: 'road deaths in India in 2025', tone: 'fg' },
  { big: '506', text: 'deaths every day', tone: 'fg' },
  { big: '25.9%', text: 'of crashes hit from behind', tone: 'caution' },
  { big: '13', text: 'killed in one fog pileup, Mathura, 16 Dec 2025', tone: 'hazard' },
  { big: '< 1 s', text: 'from hard brake to warning', tone: 'clear' }
];
const AWS = [['IoT Core', 'live pipe', 'clear'], ['Lambda', 'the brain', 'caution'], ['DynamoDB', 'live state', 'fog'], ['Cognito', 'guest access', 'fog'], ['Bedrock', 'fog vision', 'peach'], ['Strands Agents', 'voice co-pilot', 'peach'], ['Polly', 'speaks', 'clear'], ['Transcribe', 'listens', 'clear'], ['Location Service', 'maps, hospitals', 'caution'], ['SNS', 'crash SOS', 'hazard'], ['Amplify', 'hosting', 'fog'], ['CDK', 'infrastructure', 'fog']];
const HOW = [
  { offset: 36, title: 'A vehicle brakes hard', text: 'The phone feels it and tells AWS IoT Core instantly.', bg: '#ff4a3d', fg: '#ffffff', tag: 'MOTION SENSOR · GPS', n: '01' },
  { offset: 0, title: 'AWS finds who’s behind', text: 'Same road, same direction, inside each vehicle’s range.', bg: '#ffb547', fg: '#1a1206', tag: 'IOT CORE · LAMBDA', n: '02' },
  { offset: 36, title: 'They stop in time', text: 'Red flash, vibration and a voice in Hindi or English.', bg: '#49e3b5', fg: '#04211a', tag: 'VOICE · UNDER 1 S', n: '03' }
];
const RANGES = [{ k: 'Truck', p: 100, m: '1,200 m', tone: 'caution', d: 0 }, { k: 'Bus', p: 83, m: '1,000 m', tone: 'peach', d: 0.15 }, { k: 'Car', p: 42, m: '500 m', tone: 'fog', d: 0.3 }, { k: 'Bike', p: 42, m: '500 m', tone: 'fogDeep', d: 0.45 }];
const WAVE = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 0.2, 0.5, 0.8, 0.1, 0.4];
const VIEWS = [
  { href: '/drive/', tone: 'hazard', path: '/drive · phone', title: 'Driver screen', text: 'Full-screen warnings, distance countdown, safe speed for the fog, and crash SOS.' },
  { href: '/control/', tone: 'caution', path: '/control · laptop', title: 'Control room', text: 'A live map of the highway for police: every vehicle, hazard and SOS as it happens.' },
  { href: '/control/', tone: 'clear', path: '/control · traffic simulator', title: 'Chain reaction test', text: 'Start 12 vehicles, stop one suddenly, and watch every vehicle behind it stop in time.' }
];
const card = { borderRadius: 26, padding: 28 } as const;
const mono12 = (color: string) => ({ margin: 0, fontFamily: "'JetBrains Mono',monospace", fontSize: 12, color, letterSpacing: '.08em' });
const h3 = { margin: '10px 0 0', fontSize: 26, letterSpacing: '-.03em', fontWeight: 600 } as const;
const body = { margin: '10px 0 0', fontSize: 14, lineHeight: 1.55, color: 'var(--mute)' } as const;

export default function Home() {
  const art = useHeroArt();
  return (
    <div className="v0">
      <header style={{ position: 'relative', zIndex: 5, maxWidth: 1160, margin: '0 auto', padding: '26px 24px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap', borderBottom: '1px solid var(--line)' }}>
        <a href="#top" style={{ fontWeight: 600, fontSize: 20, letterSpacing: '-.02em' }}>Kohra <span className="ser">Kavach</span></a>
        <nav aria-label="Main" style={{ display: 'flex', gap: 26, fontSize: 14, color: 'var(--mute)', flexWrap: 'wrap' }}><a href="#demo">Live demo</a><a href="#how">How it works</a><a href="#features">Features</a><a href="#why">Why now</a></nav>
        <Link href="/drive/" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '10px 18px', borderRadius: 999, background: 'var(--btn)', color: 'var(--onBtn)', fontSize: 14, fontWeight: 600 }}><span className="v0-pulse" style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--hazard)' }} />Start driving</Link>
      </header>

      <section id="top" style={{ position: 'relative', height: 820 }}>
        <svg viewBox="0 0 1440 820" preserveAspectRatio="xMidYMid slice" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} aria-hidden="true">
          <GlowDefs />
          <rect className="v0-breathe" x="0" y="0" width="1440" height="820" fill="url(#v0Glow)" />
          {art.specks.map((s, i) => <circle key={i} className="v0-twinkle" cx={s.x} cy={s.y} r={s.r} style={{ fill: 'var(--speck)', animationDelay: `${s.d}s` }} />)}
          {art.rings.map((r, i) => <ellipse key={i} className="v0-sonar" cx="720" cy="372" rx={r.rx} ry={r.ry} fill="none" strokeWidth="1.2" strokeDasharray={r.dash} style={{ stroke: 'var(--hazard)', animationDelay: `${r.d}s` }} />)}
          <circle className="v0-pulse" cx="704" cy="368" r="5" style={{ fill: 'var(--hazard)' }} />
          <circle className="v0-pulse" cx="736" cy="368" r="5" style={{ fill: 'var(--hazard)' }} />
          <circle className="v0-pulse" cx="704" cy="368" r="16" style={{ fill: 'var(--hazard)' }} opacity=".25" />
          <circle className="v0-pulse" cx="736" cy="368" r="16" style={{ fill: 'var(--hazard)' }} opacity=".25" />
          <FogLines lines={art.fogA} cls="v0-waveA" />
          <FogLines lines={art.fogB} cls="v0-waveB" />
          <FogLines lines={art.fogC} cls="v0-waveC" />
          <path d="M560 820 L712 380 L728 380 L880 820 Z" style={{ fill: 'var(--peach)' }} opacity=".06" />
          <path className="v0-dash" d="M720 820 L720 384" style={{ stroke: 'var(--peach)' }} strokeWidth="2.4" strokeDasharray="40 20" opacity=".45" fill="none" />
        </svg>
        <div style={{ position: 'relative', maxWidth: 1120, margin: '0 auto', padding: '92px 24px 0', textAlign: 'center' }}>
          <p className="v0-up mono" style={{ margin: '0 0 20px', fontSize: 13, letterSpacing: '.18em', textTransform: 'uppercase', color: 'var(--caution)', animationDelay: '.05s' }}>Fog crash shield for Indian highways</p>
          <h1 className="v0-up" style={{ margin: 0, fontWeight: 700, fontSize: 'clamp(64px,10vw,150px)', lineHeight: 0.9, letterSpacing: '-.045em', animationDelay: '.15s' }}>Kohra <span className="ser" style={{ letterSpacing: '-.01em' }}>Kavach</span></h1>
          <p className="v0-up" style={{ margin: '26px auto 0', fontSize: 'clamp(20px,2.2vw,28px)', color: 'var(--fg2)', maxWidth: 640, lineHeight: 1.3, animationDelay: '.3s' }}>Fog hides the road. Not the danger.</p>
          <div className="v0-up" style={{ marginTop: 36, display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap', animationDelay: '.45s' }}>
            <Link className="v0-cta" href="/drive/">Start driving</Link>
            <a className="v0-ghost" href="#demo">Watch it work</a>
          </div>
        </div>
        <div className="v0-float" style={{ position: 'absolute', left: 'max(24px,calc(50% - 560px))', top: 430, padding: '12px 16px', borderRadius: 16, background: 'color-mix(in srgb,var(--card) 80%,transparent)', border: '1px solid var(--line2)', backdropFilter: 'blur(8px)' }}>
          <p className="mono" style={{ margin: 0, fontSize: 11, color: 'var(--hazard)', letterSpacing: '.08em' }}>HARD BRAKE · KM 126.8</p>
          <p style={{ margin: '4px 0 0', fontSize: 15, fontWeight: 600 }}>Truck stopped in fog</p>
        </div>
        <div className="v0-float" style={{ position: 'absolute', right: 'max(24px,calc(50% - 560px))', top: 470, padding: '12px 16px', borderRadius: 16, background: 'color-mix(in srgb,var(--card) 80%,transparent)', border: '1px solid var(--line2)', backdropFilter: 'blur(8px)', animationDelay: '-2.5s' }}>
          <p className="mono" style={{ margin: 0, fontSize: 11, color: 'var(--clear)', letterSpacing: '.08em' }}>8 VEHICLES WARNED</p>
          <p style={{ margin: '4px 0 0', fontSize: 15, fontWeight: 600 }}>in milliseconds</p>
        </div>
      </section>

      <div aria-label="Road safety facts" style={{ borderTop: '1px solid var(--line)', borderBottom: '1px solid var(--line)', padding: '18px 0', overflow: 'hidden' }}>
        <div className="v0-marq" style={{ display: 'flex', width: 'max-content' }}>
          {[...FACTS, ...FACTS].map((m, i) => (
            <span key={i} className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: 12, padding: '0 26px', fontSize: 13, whiteSpace: 'nowrap', color: 'var(--dim)' }}>
              <span style={{ color: `var(--${m.tone})` }}>{m.big}</span>{m.text}<span style={{ color: 'var(--hazard)', marginLeft: 26 }}>/</span>
            </span>
          ))}
        </div>
      </div>

      <section style={{ maxWidth: 820, margin: '0 auto', padding: '130px 24px 40px' }}>
        <h2 style={{ margin: 0, fontWeight: 500, fontSize: 'clamp(32px,3.8vw,50px)', lineHeight: 1.1, letterSpacing: '-.03em' }}>You can see <span style={{ color: 'var(--caution)' }}>40 metres</span>. You&apos;re doing 80. A truck just stopped <span style={{ color: 'var(--hazard)' }}>300 metres</span> ahead.</h2>
        <div role="img" aria-label="Your view ends at 40 metres, the stopped truck is at 300 metres" className="v0-box" style={{ marginTop: 34, position: 'relative', height: 56, borderRadius: 14, overflow: 'hidden' }}>
          <div className="v0-grow" style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: '13%', background: 'linear-gradient(90deg,color-mix(in srgb,var(--caution) 35%,transparent),color-mix(in srgb,var(--caution) 10%,transparent))' }} />
          <div style={{ position: 'absolute', left: '13%', top: 0, bottom: 0, right: 0, background: 'repeating-linear-gradient(90deg,var(--veil) 0 10px,transparent 10px 20px)' }} />
          <span className="mono" style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', fontSize: 12 }}>YOU</span>
          <span className="mono" style={{ position: 'absolute', left: '13%', top: '50%', transform: 'translate(8px,-50%)', fontSize: 12, color: 'var(--caution)' }}>40 m · you can see this far</span>
          <span className="v0-pulse mono" style={{ position: 'absolute', right: 16, top: '50%', transform: 'translateY(-50%)', display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--hazard)' }}><span style={{ width: 12, height: 12, borderRadius: 3, background: 'var(--hazard)' }} />300 m · stopped truck</span>
        </div>
        <p style={{ margin: '30px 0 0', fontSize: 19, lineHeight: 1.65, color: 'var(--mute)' }}>Nobody behind it knows. In fog, one hard brake turns into twenty crashes in seconds. Kohra Kavach turns every phone on the road into a fog sensor. The moment a vehicle brakes hard, everyone behind it hears it, feels it and sees it: <span style={{ color: 'var(--fg)' }}>in under a second.</span></p>
      </section>

      <RoadDemo />

      <section id="how" style={{ maxWidth: 1160, margin: '0 auto', padding: '110px 24px 40px' }}>
        <p className="v0-kick" style={{ marginBottom: 14 }}>How it works</p>
        <h2 className="v0-h2" style={{ maxWidth: 700 }}>Three steps. <span className="ser">Under one second.</span></h2>
        <div style={{ marginTop: 56, display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,300px),1fr))', gap: 18, alignItems: 'start' }}>
          {HOW.map((h) => (
            <div key={h.n} className="v0-card v0-box" style={{ marginTop: h.offset, padding: 20, borderRadius: 28 }}>
              <p style={{ margin: '6px 6px 0', fontSize: 20, lineHeight: 1.25, letterSpacing: '-.02em', fontWeight: 500 }}>{h.title}</p>
              <p style={{ margin: '8px 6px 0', fontSize: 14, lineHeight: 1.55, color: 'var(--mute)' }}>{h.text}</p>
              <div style={{ marginTop: 22, height: 210, borderRadius: 20, background: h.bg, color: h.fg, padding: '18px 20px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', position: 'relative', overflow: 'hidden' }}>
                <span className="mono" style={{ fontSize: 12 }}>{h.tag}</span>
                <span style={{ fontSize: 118, fontWeight: 300, letterSpacing: '-.06em', lineHeight: 0.78 }}>{h.n}</span>
                <span className="v0-pulse" style={{ position: 'absolute', right: 18, top: 18, width: 12, height: 12, borderRadius: '50%', background: h.fg }} />
              </div>
            </div>
          ))}
        </div>
      </section>

      <section id="features" style={{ maxWidth: 1160, margin: '0 auto', padding: '110px 24px 40px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'end', gap: 24, flexWrap: 'wrap' }}>
          <h2 className="v0-h2" style={{ maxWidth: 640 }}>Built for the worst <span className="ser">minute</span> of winter driving</h2>
          <p style={{ margin: 0, maxWidth: 340, fontSize: 15, lineHeight: 1.55, color: 'var(--mute)' }}>Made for real drivers on the Yamuna Expressway, in the fog season.</p>
        </div>
        <div style={{ marginTop: 48, display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,520px),1fr))', gap: 16 }}>
          <div className="v0-card v0-box" style={card}>
            <p style={mono12('var(--caution)')}>TRUCKS &amp; BUSES FIRST</p>
            <h3 style={h3}>Heavy vehicles hear it earlier</h3>
            <div style={{ marginTop: 22, display: 'flex', flexDirection: 'column', gap: 12 }}>
              {RANGES.map((r) => (
                <div key={r.k} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <span style={{ width: 48, fontSize: 13, color: 'var(--mute)' }}>{r.k}</span>
                  <div style={{ flex: 1, height: 12, borderRadius: 6, background: 'var(--bg2)', overflow: 'hidden' }}><div className="v0-grow" style={{ width: `${r.p}%`, height: '100%', borderRadius: 6, background: `var(--${r.tone})`, animationDelay: `${r.d}s` }} /></div>
                  <span className="mono" style={{ width: 64, textAlign: 'right', fontSize: 12 }}>{r.m}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="v0-card v0-box" style={{ ...card, display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ flex: '1 1 200px' }}>
              <p style={mono12('var(--peach)')}>AI FOG VISION</p>
              <h3 style={h3}>The camera reads the fog</h3>
              <p style={body}>Bedrock estimates visibility from a road photo and sets a safe speed.</p>
            </div>
            <div style={{ position: 'relative', width: 220, height: 150, borderRadius: 16, overflow: 'hidden', background: 'linear-gradient(180deg,#cfd6df 0%,#b6bfcb 55%,#7b8492 56%,#5c6472 100%)' }}>
              <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg,rgba(236,240,245,.9),rgba(236,240,245,.4) 70%)' }} />
              <div style={{ position: 'absolute', left: '47%', bottom: 0, width: '6%', height: '44%', background: 'rgba(40,44,52,.35)', clipPath: 'polygon(40% 0,60% 0,100% 100%,0 100%)' }} />
              <div className="v0-scan" style={{ position: 'absolute', left: 0, right: 0, height: 2, background: '#ff4a3d', boxShadow: '0 0 12px #ff4a3d' }} />
              <span className="mono" style={{ position: 'absolute', left: 10, bottom: 10, padding: '5px 10px', borderRadius: 999, background: '#04060a', color: '#eef3f8', fontSize: 12 }}>≈ 30 m · dense</span>
            </div>
          </div>
          <div className="v0-card v0-box" style={card}>
            <p style={mono12('var(--clear)')}>VOICE CO-PILOT</p>
            <h3 style={h3}>Ask in Hindi, hear it in Hindi</h3>
            <div style={{ marginTop: 18, display: 'flex', flexDirection: 'column', gap: 8, fontFamily: "'Noto Sans Devanagari',sans-serif" }}>
              <span style={{ alignSelf: 'flex-end', padding: '10px 14px', borderRadius: '16px 16px 4px 16px', background: 'var(--btn)', color: 'var(--onBtn)', fontSize: 15 }}>कितना कोहरा है आगे?</span>
              <div style={{ alignSelf: 'flex-start', display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', borderRadius: '16px 16px 16px 4px', background: 'var(--bg2)', border: '1px solid var(--line2)' }}>
                <div aria-hidden="true" style={{ display: 'flex', gap: 3, alignItems: 'center', height: 24 }}>{WAVE.map((w, i) => <span key={i} className="v0-bar" style={{ width: 3, height: 24, borderRadius: 2, background: 'var(--clear)', animationDelay: `${w}s` }} />)}</div>
                <span style={{ fontSize: 15 }}>अगले 2 किमी घना कोहरा है।</span>
              </div>
            </div>
          </div>
          <div className="v0-card v0-box" style={{ ...card, display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ flex: '1 1 200px' }}>
              <p style={mono12('var(--hazard)')}>CRASH SOS</p>
              <h3 style={h3}>Help knows the exact km</h3>
              <p style={body}>After a crash, a 10 second &quot;I&apos;m OK&quot; countdown. Then the control room gets the exact km and the nearest hospital.</p>
            </div>
            <div style={{ position: 'relative', width: 120, height: 120 }}>
              <svg viewBox="0 0 120 120" width="120" height="120" aria-hidden="true"><circle cx="60" cy="60" r="48" fill="none" style={{ stroke: 'var(--line2)' }} strokeWidth="8" /><circle className="v0-count" cx="60" cy="60" r="48" fill="none" style={{ stroke: 'var(--hazard)' }} strokeWidth="8" strokeLinecap="round" strokeDasharray="302" transform="rotate(-90 60 60)" /></svg>
              <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15, fontWeight: 600 }}>I&apos;m OK?</span>
            </div>
          </div>
        </div>
      </section>

      <section id="why" style={{ maxWidth: 1160, margin: '0 auto', padding: '110px 24px 40px' }}>
        <div className="v0-box" style={{ borderRadius: 28, padding: 'clamp(28px,5vw,56px) clamp(22px,4vw,48px)' }}>
          <p className="mono" style={{ margin: 0, fontSize: 12, letterSpacing: '.12em', color: 'var(--hazard)' }}>16 DEC 2025 · 4:30 AM · YAMUNA EXPRESSWAY, MATHURA</p>
          <h2 style={{ margin: '16px 0 0', maxWidth: 900, fontSize: 'clamp(30px,3.4vw,46px)', lineHeight: 1.12, letterSpacing: '-.03em', fontWeight: 500 }}>Buses and cars piled up in dense fog and caught fire. <span style={{ background: 'var(--hazard)', color: '#fff', padding: '0 .14em', borderRadius: 4 }}>13 people died.</span> Nobody behind could see the first stop.</h2>
          <Stats />
          <p style={{ margin: '30px 0 0', fontSize: 12, color: 'var(--dim)' }}>Sources: MoRTH, Road Accidents in India 2025 (released 11 Dec 2026); PTI and Hindustan Times, 16 to 17 Dec 2025.</p>
        </div>
      </section>

      <section style={{ maxWidth: 1160, margin: '0 auto', padding: '110px 24px 40px' }}>
        <p className="v0-kick" style={{ marginBottom: 28 }}>Three views, one shield</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,300px),1fr))', gap: 18 }}>
          {VIEWS.map((v) => (
            <Link key={v.title} href={v.href} className="v0-card v0-box" style={{ borderRadius: 22, padding: 30, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <span className="mono" style={{ fontSize: 12, color: `var(--${v.tone})` }}>{v.path}</span>
              <span style={{ fontSize: 26, fontWeight: 600, letterSpacing: '-.02em' }}>{v.title}</span>
              <span style={{ fontSize: 15, lineHeight: 1.6, color: 'var(--mute)' }}>{v.text}</span>
              <span style={{ marginTop: 8, fontSize: 14, fontWeight: 500, color: `var(--${v.tone})` }}>Open →</span>
            </Link>
          ))}
        </div>
      </section>

      <section style={{ padding: '100px 0 0' }}>
        <p className="v0-kick" style={{ maxWidth: 1160, margin: '0 auto 22px', padding: '0 24px' }}>Built on AWS</p>
        <div style={{ borderTop: '1px solid var(--line)', borderBottom: '1px solid var(--line)', padding: '22px 0', overflow: 'hidden' }}>
          <div className="v0-marq" style={{ display: 'flex', width: 'max-content', animationDuration: '30s' }}>
            {[...AWS, ...AWS].map(([n, r, tone], i) => (
              <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 10, margin: '0 10px', padding: '10px 18px', borderRadius: 999, border: '1px solid var(--line2)', fontSize: 15, whiteSpace: 'nowrap' }}>
                <span style={{ width: 7, height: 7, borderRadius: '50%', background: `var(--${tone})` }} />{n}<span style={{ color: 'var(--dim)', fontSize: 13 }}>{r}</span>
              </span>
            ))}
          </div>
        </div>
      </section>

      <section style={{ position: 'relative', height: 560, overflow: 'hidden' }}>
        <svg viewBox="0 0 1440 560" preserveAspectRatio="xMidYMid slice" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} aria-hidden="true">
          <GlowDefs />
          <rect className="v0-breathe" x="0" y="0" width="1440" height="560" fill="url(#v0Glow)" transform="translate(0,40)" />
          <g transform="translate(0,40)"><FogLines lines={art.fogA} cls="v0-waveB" /></g>
        </svg>
        <div style={{ position: 'relative', maxWidth: 900, margin: '0 auto', padding: '110px 24px 0', textAlign: 'center' }}>
          <h2 style={{ margin: 0, fontSize: 'clamp(44px,6vw,84px)', lineHeight: 0.95, letterSpacing: '-.045em', fontWeight: 700 }}>Fog season is here. <span className="ser" style={{ display: 'block' }}>Be seen before it&apos;s too late.</span></h2>
          <div style={{ marginTop: 32, display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
            <Link className="v0-cta" href="/drive/">Start driving</Link>
            <Link className="v0-ghost" href="/control/">Open the control room</Link>
          </div>
        </div>
      </section>

      <footer className="mono" style={{ maxWidth: 1160, margin: '0 auto', padding: '28px 24px 44px', borderTop: '1px solid var(--line)', display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', fontSize: 12, color: 'var(--dim)' }}>
        <span>Kohra Kavach · कोहरा कवच · Team Gajar Ka Halwa Era</span>
        <span>Never use your phone while driving. Warnings are spoken.</span>
      </footer>
    </div>
  );
}

'use client';
import Link from 'next/link';
import { useMemo } from 'react';
import { CORRIDORS } from '@kk/core';
import { Logo, Wordmark, roadGeom, useClock } from '@/lib/ui';

const ROAD = roadGeom([[-40, 118], [110, 122], [240, 160], [360, 236], [500, 318], [650, 372], [800, 438], [930, 520], [1040, 590]]);
const KINDS = ['truck', 'car', 'bus', 'car', 'bike', 'car', 'truck'] as const;
const fillOf = (k: string) => (k === 'truck' ? '#F4A81D' : k === 'bus' ? '#7FA7D9' : '#FFFFFF');
const lenOf = (k: string) => (k === 'truck' ? 40 : k === 'bus' ? 34 : k === 'bike' ? 14 : 22);
const indian = (n: number) => { const s = String(Math.round(n)); return s.length <= 3 ? s : `${s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${s.slice(-3)}`; };
const AWS: [string, string, string][] = [['IoT Core', 'live pipe', '#1E8A5A'], ['Lambda', 'the brain', '#F4A81D'], ['DynamoDB', 'live state', '#7FA7D9'], ['Cognito', 'guest access', '#A39A8E'], ['Bedrock', 'fog vision and co-pilot', '#E5482A'], ['Polly', 'speaks Hindi', '#1E8A5A'], ['SNS', 'crash SOS', '#E5482A'], ['API Gateway', 'state and AI', '#7FA7D9'], ['Amplify', 'hosting', '#A39A8E'], ['CDK', 'infrastructure', '#F4A81D']];
const H2 = { margin: '12px 0 0', fontSize: 56, lineHeight: 1, fontWeight: 600, letterSpacing: '-.04em' } as const;
const SECTION = { maxWidth: 1240, margin: '0 auto', padding: '120px 32px 0' } as const;
const H3 = { margin: '20px 0 0', fontSize: 24, lineHeight: 1.2, fontWeight: 600, letterSpacing: '-.02em' } as const;
const BODY = { margin: '8px 0 0', fontSize: 15, lineHeight: 1.5, color: 'var(--mute)' } as const;

export default function Landing() {
  const ms = useClock(120);
  const sec = ms / 1000;

  // ---- chain reaction map, 14 s loop ----
  const L = 14, t = sec % L, H = 0.62, v = 0.035, meters = 3000;
  const cars: { x: number; y: number; a: number; len: number; fill: string }[] = [];
  const tags: { l: number; t: number; text: string; bg: string; fg: string }[] = [];
  const lp = ROAD.at(Math.min(H, H - v * 5 + v * t), -1);
  const leadStopped = t >= 5;
  cars.push({ ...lp, len: 40, fill: leadStopped ? '#E5482A' : '#F4A81D' });
  if (leadStopped && t < 12.6) tags.push({ l: lp.x / 10, t: lp.y / 6.2, text: 'HARD BRAKE', bg: '#E5482A', fg: '#FFFFFF' });
  for (let k = 1; k <= 6; k++) {
    const tw = 5 + 0.3 * k, sp = H - 0.03 * k, s0 = sp - 0.04 - v * tw;
    let s: number;
    if (t < tw) s = s0 + v * t;
    else { const stw = s0 + v * tw, d = sp - stw, T = (2 * d) / v, tau = Math.min(t - tw, T); s = stw + v * tau - ((v * v) / (4 * d)) * tau * tau; }
    const p = ROAD.at(s, -1), kind = KINDS[k];
    cars.push({ ...p, len: lenOf(kind), fill: fillOf(kind) });
    if (t >= tw && t < 12.6 && (k === 1 || k === 3 || k === 5)) {
      const gap = Math.round(((H - s) * meters) / 10) * 10, crit = gap < 400, safe = t - tw > 2.6;
      tags.push({ l: p.x / 10, t: p.y / 6.2, text: safe ? 'Stopped safely' : `${crit ? 'BRAKE NOW' : 'SLOW DOWN'} ${gap} m`, bg: safe ? '#1E8A5A' : crit ? '#16130F' : '#F4A81D', fg: safe || crit ? '#FFFFFF' : '#16130F' });
    }
  }
  for (let j = 0; j < 3; j++) { const p = ROAD.at(1 - ((sec * 0.03 + j * 0.33) % 1), 1); cars.push({ ...p, a: p.a + 180, len: 22, fill: '#FFFFFF' }); }
  const hz = ROAD.at(H, -1);
  const showHazard = t >= 5 && t < 12.6;
  const stage = t < 5 ? 0 : t < 5.3 ? 1 : t < 5.6 ? 2 : t < 9.2 ? 3 : 4;
  const stageNames: [string, string][] = [['Cruising in fog', '#1E8A5A'], ['Hard brake detected', '#B8321A'], ['AWS finds 6 vehicles behind', '#7A4A00'], ['Warnings delivered', '#B8321A'], ['Everyone stopped · 0 crashes', '#1E8A5A']];
  const stepText = ['Cruising at 60 km/h in 40 m fog', 'Truck brakes hard at km 124.7', 'IoT Core and Lambda find who is behind', 'Each phone gets its own warning', 'Everyone stops in time'];

  // ---- hero phone, 10 s loop ----
  const h = sec % 10, braking = h >= 3 && h < 7.5, stopped = h >= 7.5;
  const metres = braking ? Math.max(30, Math.round(300 - (h - 3) * 62)) : 0;
  const vis = 38 + Math.round(3 * Math.sin(sec / 1.7));
  const warned = braking || stopped ? Math.min(8, Math.floor((h - 3) * 10) + 1) : 0;
  const chipBg = braking ? 'rgba(255,255,255,.18)' : '#FFFFFF';

  // ---- count-up stats and small loops ----
  const e = 1 - Math.pow(1 - Math.min(1, sec / 2.4), 3);
  const sosLeft = Math.max(0, 10 - Math.floor(sec % 11));
  const chainStep = Math.floor((sec * 2.4) % 9);
  const tl = Math.floor((sec * 6) % 52);
  const wave = useMemo(() => Array.from({ length: 28 }, (_, i) => ({ h: 12 + Math.round(Math.abs(Math.sin(i * 1.3)) * 38) + (i === 18 ? 18 : 0), c: i > 16 && i < 21 ? '#E5482A' : '#16130F', d: i * 0.07 })), []);
  const stats = [
    { k: 'Road deaths, 2025', big: indian(184769 * e), unit: '', text: 'people killed on India’s roads, the highest ever', c: '#16130F' },
    { k: 'Rear-end crashes', big: (25.9 * e).toFixed(1), unit: '%', text: 'of crashes hit from behind, the crash fog causes', c: '#B8321A' },
    { k: 'One fog pileup', big: String(Math.round(13 * e)), unit: ' lives', text: 'lost on the Yamuna Expressway near Mathura', c: '#16130F' },
    { k: 'Truck warning range', big: (1.2 * e).toFixed(1), unit: ' km', text: 'early warning for loaded trucks, which need the most room', c: '#7A4A00' }
  ];

  return (
    <div style={{ width: '100%', overflow: 'hidden' }}>
      <style>{`@media (max-width:980px){.kk-float{display:none!important}.kk-hero{font-size:52px!important}.kk-navmid{display:none!important}.kk-h2{font-size:40px!important}}`}</style>
      <header style={{ maxWidth: 1240, margin: '0 auto', padding: '24px 32px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
        <a href="#top" style={{ display: 'flex', alignItems: 'center', gap: 10 }}><Logo /><Wordmark /></a>
        <nav className="kk-navmid" aria-label="Main" style={{ display: 'flex', gap: 4, padding: 5, borderRadius: 999, background: 'var(--card)', border: '1px solid var(--line)', fontSize: 14, fontWeight: 500 }}>
          <a href="#demo" style={{ padding: '9px 16px', borderRadius: 999, background: 'var(--ink)', color: '#FFFFFF' }}>Live demo</a>
          <a href="#how" style={{ padding: '9px 16px', borderRadius: 999 }}>How it works</a>
          <a href="#roads" style={{ padding: '9px 16px', borderRadius: 999 }}>Expressways</a>
          <a href="#features" style={{ padding: '9px 16px', borderRadius: 999 }}>Features</a>
        </nav>
        <Link href="/drive/" className="btn btn-ink" style={{ height: 44, padding: '0 20px', fontSize: 14 }}><span className="blink dot" style={{ background: 'var(--amber)' }} />Open the app</Link>
      </header>

      <section id="top" style={{ position: 'relative', maxWidth: 1240, margin: '0 auto', padding: '0 32px' }}>
        <div className="card" style={{ position: 'relative', borderRadius: 40, padding: '72px 32px 0', textAlign: 'center', overflow: 'hidden', minHeight: 840 }}>
          <span className="pill rise" style={{ background: 'var(--paper)', animationDelay: '.05s' }}><span className="blink dot" style={{ background: 'var(--hazard)' }} />Fog season · {CORRIDORS.length} expressways across India</span>
          <h1 className="kk-hero rise" style={{ margin: '22px auto 0', maxWidth: 1300, fontSize: 'clamp(48px, 6.6vw, 92px)', lineHeight: 0.95, fontWeight: 600, letterSpacing: '-.045em', animationDelay: '.15s' }}><span style={{ color: 'var(--soft)' }}>One brake in fog.</span><br />Everyone behind it knows.</h1>
          <p className="rise" style={{ margin: '24px auto 0', maxWidth: 620, fontSize: 18, lineHeight: 1.55, color: 'var(--mute)', animationDelay: '.3s' }}>Kohra Kavach turns every phone on the highway into a fog sensor. When one vehicle brakes hard, every vehicle behind it is warned in milliseconds.</p>
          <div className="rise" style={{ marginTop: 32, display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap', animationDelay: '.45s' }}>
            <Link href="/drive/" className="btn btn-ink">Start driving</Link>
            <a href="#demo" className="btn btn-card">Watch the chain reaction</a>
          </div>

          <div style={{ position: 'relative', margin: '56px auto 0', width: 300, height: 420 }}>
            <div style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: -60, borderRadius: '44px 44px 0 0', border: '9px solid var(--ink)', borderBottom: 0, background: braking ? '#E5482A' : stopped ? '#DDF0E5' : '#F2EDE6', transition: 'background .5s', padding: '26px 20px 0', textAlign: 'left', color: braking ? '#FFFFFF' : '#16130F' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, fontWeight: 600 }}>
                <span style={{ padding: '5px 10px', borderRadius: 999, background: chipBg }}>Car · You</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><span className="blink dot" style={{ width: 7, height: 7, background: braking ? '#FFFFFF' : '#1E8A5A' }} />Live</span>
              </div>
              <p style={{ margin: '22px 0 0', fontSize: 12, fontWeight: 600, letterSpacing: '.08em', textTransform: 'uppercase', opacity: 0.75 }}>{braking ? 'Stopped vehicle ahead' : stopped ? 'You are safe' : 'Fog ahead'}</p>
              <p style={{ margin: '4px 0 0', fontSize: 36, lineHeight: 1, fontWeight: 700, letterSpacing: '-.04em' }}>{braking ? 'BRAKE NOW' : stopped ? 'Stopped safely' : 'Drive safe'}</p>
              <div style={{ marginTop: 18, display: 'flex', alignItems: 'baseline', gap: 6 }}>
                <span className="num" style={{ fontSize: 96, lineHeight: 0.9 }}>{braking ? metres : stopped ? 0 : 60}</span>
                <span style={{ fontSize: 15, fontWeight: 600, opacity: 0.7 }}>{braking ? 'metres' : 'km/h'}</span>
              </div>
              <div style={{ marginTop: 14, height: 8, borderRadius: 999, background: braking ? 'rgba(255,255,255,.25)' : '#E1D9CE', overflow: 'hidden' }}><div style={{ height: '100%', width: `${braking ? Math.round((metres / 300) * 100) : stopped ? 0 : 60}%`, borderRadius: 999, background: braking ? '#FFFFFF' : stopped ? '#1E8A5A' : '#16130F', transition: 'width .3s linear' }} /></div>
              <p className="hi" style={{ margin: '16px 0 0', fontSize: 16, lineHeight: 1.45, fontWeight: 600, minHeight: 46 }}>{braking ? `आगे ${metres} मीटर पर गाड़ी रुकी है। ब्रेक लगाइए।` : stopped ? 'आप सुरक्षित रुक गए।' : 'आगे कोहरा है। धीरे चलिए।'}</p>
              <div style={{ marginTop: 14, display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 8 }}>
                <div style={{ padding: '10px 12px', borderRadius: 16, background: chipBg }}><p style={{ margin: 0, fontSize: 11, fontWeight: 600, opacity: 0.7 }}>VISIBILITY</p><p className="num" style={{ margin: '2px 0 0', fontSize: 22 }}>{vis} m</p></div>
                <div style={{ padding: '10px 12px', borderRadius: 16, background: chipBg }}><p style={{ margin: 0, fontSize: 11, fontWeight: 600, opacity: 0.7 }}>SAFE SPEED</p><p className="num" style={{ margin: '2px 0 0', fontSize: 22 }}>30 km/h</p></div>
              </div>
            </div>
          </div>

          <div className="kk-float pop" style={floatStyle({ left: '6%', top: 560, animationDelay: '.9s' })}>
            <span style={iconBox('var(--hazardBg)')}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#B8321A" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 6h11v10H2zM13 9h5l3 3.5V16h-8" /><circle cx="6" cy="18" r="1.6" /><circle cx="17" cy="18" r="1.6" /></svg></span>
            <div style={{ textAlign: 'left' }}><p style={{ margin: 0, fontSize: 12, fontWeight: 600, color: 'var(--hazardInk)' }}>HARD BRAKE · KM 126.8</p><p style={{ margin: '2px 0 0', fontSize: 15, fontWeight: 600 }}>Truck stopped in fog</p></div>
          </div>
          <div className="kk-float pop bob" style={floatStyle({ left: '9%', top: 690, animationDelay: '1.3s, 0s' })}>
            <div style={{ position: 'relative', width: 56, height: 42, borderRadius: 10, overflow: 'hidden', background: '#C9CFD3' }}><div style={{ position: 'absolute', inset: 0, background: 'rgba(242,237,230,.7)' }} /><div className="scan" style={{ position: 'absolute', left: 0, right: 0, height: 2, background: 'var(--hazard)' }} /></div>
            <div style={{ textAlign: 'left' }}><p style={{ margin: 0, fontSize: 12, fontWeight: 600, color: 'var(--mute)' }}>AI FOG VISION</p><p className="num" style={{ margin: '2px 0 0', fontSize: 15, letterSpacing: '-.02em' }}>{vis} m · dense fog</p></div>
          </div>
          <div className="kk-float pop" style={floatStyle({ right: '6%', top: 540, animationDelay: '1.1s' })}>
            <div style={{ textAlign: 'left' }}><p style={{ margin: 0, fontSize: 12, fontWeight: 600, color: 'var(--mute)' }}>VEHICLES WARNED</p><p style={{ margin: '2px 0 0', display: 'flex', alignItems: 'baseline', gap: 6 }}><span className="num" style={{ fontSize: 34, lineHeight: 1 }}>{warned}</span><span style={{ fontSize: 13, color: 'var(--mute)' }}>in {braking || stopped ? 3 : 2} ms</span></p></div>
            <div aria-hidden="true" style={{ display: 'flex', gap: 3, alignItems: 'flex-end', height: 34 }}>{Array.from({ length: 8 }, (_, i) => <span key={i} style={{ width: 5, height: 8 + i * 3.4, borderRadius: 3, background: i < warned ? '#16130F' : '#E1D9CE' }} />)}</div>
          </div>
          <div className="kk-float pop bob" style={floatStyle({ right: '9%', top: 680, animationDelay: '1.5s, -2s' })}>
            <span style={{ ...iconBox('var(--ink)'), color: '#FFFFFF', fontSize: 12, fontWeight: 700 }}>SOS</span>
            <div style={{ textAlign: 'left' }}><p style={{ margin: 0, fontSize: 12, fontWeight: 600, color: 'var(--mute)' }}>NEAREST HOSPITAL</p><p style={{ margin: '2px 0 0', fontSize: 15, fontWeight: 600 }}>Nayati Medicity · 25 km</p></div>
          </div>
        </div>
      </section>

      <section style={{ maxWidth: 1240, margin: '0 auto', padding: '24px 32px 0' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 16 }}>
          {stats.map((s) => (
            <div key={s.k} className="card lift" style={{ padding: '24px 26px 26px', borderRadius: 28 }}>
              <p className="label" style={{ margin: 0 }}>{s.k}</p>
              <p className="num" style={{ margin: '14px 0 0', fontSize: 56, lineHeight: 1, color: s.c }}>{s.big}<span style={{ fontSize: 22, color: 'var(--soft)', letterSpacing: '-.02em' }}>{s.unit}</span></p>
              <p style={{ margin: '12px 0 0', fontSize: 15, lineHeight: 1.5, color: 'var(--mute)' }}>{s.text}</p>
            </div>
          ))}
        </div>
        <p style={{ margin: '14px 4px 0', fontSize: 13, color: 'var(--mute)' }}>Sources: MoRTH, Road Accidents in India 2025. PTI and Hindustan Times, 16 to 17 Dec 2025.</p>
      </section>

      <section id="demo" style={SECTION}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 24, flexWrap: 'wrap' }}>
          <div>
            <p className="label" style={{ margin: 0 }}>Live demo · runs on a loop</p>
            <h2 className="kk-h2" style={H2}><span style={{ color: 'var(--soft)' }}>Watch one brake</span><br />protect everyone.</h2>
          </div>
          <span className="pill" style={{ height: 40, color: stageNames[stage][1], borderColor: stageNames[stage][1] }}><span className="blink dot" style={{ background: stageNames[stage][1] }} />{stageNames[stage][0]}</span>
        </div>
        <div style={{ marginTop: 32, display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'stretch' }}>
          <div className="card" style={{ flex: '999 1 620px', minWidth: 0, padding: 12, borderRadius: 32 }}>
            <div style={{ position: 'relative', width: '100%', aspectRatio: '1000/620', borderRadius: 24, overflow: 'hidden', background: 'var(--map)' }} role="img" aria-label="A truck stops in fog and the vehicles behind it are warned one after another and stop in time">
              <svg viewBox="0 0 1000 620" preserveAspectRatio="none" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} aria-hidden="true">
                <MapBackdrop />
                <path d={ROAD.d} fill="none" stroke="#DCD2C4" strokeWidth="46" strokeLinecap="round" strokeLinejoin="round" />
                <path d={ROAD.d} fill="none" stroke="#FFFFFF" strokeWidth="40" strokeLinecap="round" strokeLinejoin="round" />
                <path d={ROAD.d} fill="none" stroke="#16130F" strokeOpacity=".14" strokeWidth="1.6" strokeDasharray="14 12" />
                {showHazard && <><circle className="ring" cx={hz.x} cy={hz.y} r="26" fill="none" stroke="#E5482A" strokeWidth="3" /><circle className="ring" cx={hz.x} cy={hz.y} r="26" fill="none" stroke="#E5482A" strokeWidth="2" style={{ animationDelay: '.6s' }} /></>}
                {cars.map((c, i) => <Vehicle key={i} {...c} />)}
              </svg>
              {tags.map((g, i) => <span key={i} style={tagStyle(g)}>{g.text}</span>)}
              <div style={{ position: 'absolute', left: 16, top: 16, padding: '12px 16px', borderRadius: 18, background: 'var(--card)', border: '1px solid var(--line)' }}>
                <p style={{ margin: 0, fontSize: 17, fontWeight: 600, letterSpacing: '-.02em' }}>Yamuna Expressway · km 124</p>
                <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--mute)' }}>towards Agra · visibility {vis} m</p>
              </div>
              <div style={{ position: 'absolute', left: 16, bottom: 16, display: 'flex', alignItems: 'center', gap: 10, padding: '8px 8px 8px 16px', borderRadius: 999, background: 'var(--card)', border: '1px solid var(--line)', fontSize: 14, fontWeight: 600 }}>
                <span>10 vehicles</span><span style={{ color: 'var(--mute)', fontWeight: 500 }}>· 0 crashes</span>
                <span style={{ padding: '6px 12px', borderRadius: 999, background: 'var(--ink)', color: '#FFFFFF' }}>Demo</span>
              </div>
            </div>
          </div>
          <div style={{ flex: '1 1 320px', display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="card" style={{ padding: 24, borderRadius: 28 }}>
              <p className="label" style={{ margin: 0 }}>Chain reaction</p>
              <p style={{ margin: '8px 0 0', fontSize: 24, lineHeight: 1.2, fontWeight: 600, letterSpacing: '-.02em' }}>Truck brakes at km 124.7</p>
              <ol style={{ margin: '20px 0 0', padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {stepText.map((text, i) => {
                  const on = i === stage, done = i < stage;
                  return (
                    <li key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', borderRadius: 16, background: on ? '#F2EDE6' : 'transparent', transition: 'background .4s' }}>
                      <span className="num" style={{ width: 28, height: 28, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, letterSpacing: 0, background: on ? '#16130F' : done ? '#DDF0E5' : '#F2EDE6', color: on ? '#FFFFFF' : done ? '#1E8A5A' : '#6B6359' }}>{i + 1}</span>
                      <span style={{ fontSize: 15, fontWeight: on ? 600 : 500, color: on || done ? '#16130F' : '#6B6359' }}>{text}</span>
                    </li>
                  );
                })}
              </ol>
            </div>
            <div className="card" style={{ padding: 24, borderRadius: 28, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div><p className="label" style={{ margin: 0 }}>Brake to warning</p><p className="num" style={{ margin: '8px 0 0', fontSize: 48, lineHeight: 1 }}>{braking || stopped ? 3 : 2}<span style={{ fontSize: 20, color: 'var(--soft)', letterSpacing: '-.02em' }}> ms</span></p></div>
              <Link href="/control/" className="btn btn-ink" style={{ height: 44, fontSize: 14 }}>Open control room</Link>
            </div>
          </div>
        </div>
      </section>

      <section id="how" style={SECTION}>
        <p className="label" style={{ margin: 0 }}>How it works</p>
        <h2 className="kk-h2" style={H2}><span style={{ color: 'var(--soft)' }}>Three steps.</span> Under one second.</h2>
        <div style={{ marginTop: 40, display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(300px,1fr))', gap: 16 }}>
          <div className="card lift" style={{ padding: 28, borderRadius: 28 }}>
            <span className="num" style={{ fontSize: 56, lineHeight: 1, color: 'var(--soft)' }}>01</span>
            <p style={H3}>A vehicle brakes hard</p>
            <p style={BODY}>The phone&apos;s motion sensor feels the jolt and tells AWS IoT Core straight away.</p>
            <div aria-hidden="true" style={{ marginTop: 24, height: 72, display: 'flex', alignItems: 'center', gap: 4, padding: '0 14px', borderRadius: 18, background: 'var(--paper)' }}>
              {wave.map((w, i) => <span key={i} className="bar" style={{ flex: 1, height: w.h, borderRadius: 3, background: w.c, animationDelay: `${w.d}s` }} />)}
            </div>
          </div>
          <div className="card lift" style={{ padding: 28, borderRadius: 28 }}>
            <span className="num" style={{ fontSize: 56, lineHeight: 1, color: 'var(--soft)' }}>02</span>
            <p style={H3}>AWS finds who is behind</p>
            <p style={BODY}>Same road, same direction, inside each vehicle&apos;s own warning range.</p>
            <div aria-hidden="true" style={{ marginTop: 24, height: 72, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 18px', borderRadius: 18, background: 'var(--paper)' }}>
              {Array.from({ length: 6 }, (_, i) => <span key={i} style={{ width: i === 0 || i === 4 ? 30 : 20, height: 14, borderRadius: 4, background: 5 - i < chainStep ? '#E5482A' : '#16130F', transition: 'background .3s' }} />)}
              <span style={{ width: 22, height: 22, borderRadius: '50%', background: 'var(--hazard)' }} />
            </div>
          </div>
          <div className="card lift" style={{ padding: 28, borderRadius: 28 }}>
            <span className="num" style={{ fontSize: 56, lineHeight: 1, color: 'var(--soft)' }}>03</span>
            <p style={H3}>Everyone stops in time</p>
            <p style={BODY}>A red screen, a vibration and a voice in Hindi or English.</p>
            <div style={{ marginTop: 24, height: 72, display: 'flex', alignItems: 'center', gap: 12, padding: '0 18px', borderRadius: 18, background: 'var(--hazard)', color: '#FFFFFF' }}>
              <span style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-.03em' }}>BRAKE NOW</span>
              <span className="hi" style={{ fontSize: 14, fontWeight: 600, opacity: 0.9 }}>ब्रेक लगाइए</span>
            </div>
          </div>
        </div>
      </section>

      <section id="roads" style={SECTION}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 24, flexWrap: 'wrap' }}>
          <div>
            <p className="label" style={{ margin: 0 }}>Coverage</p>
            <h2 className="kk-h2" style={H2}><span style={{ color: 'var(--soft)' }}>{CORRIDORS.length} expressways.</span><br />One warning network.</h2>
          </div>
          <p style={{ margin: 0, maxWidth: 380, fontSize: 16, lineHeight: 1.55, color: 'var(--mute)' }}>The app finds the expressway you are on from your location. Live fog comes from Open-Meteo and live traffic from TomTom.</p>
        </div>
        <div style={{ marginTop: 40, display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))', gap: 16 }}>
          {CORRIDORS.map((c, i) => (
            <div key={c.id} className="card lift in" style={{ padding: 24, borderRadius: 28, animationDelay: `${i * 0.05}s` }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="label" style={{ margin: 0 }}>{c.state}</span>
                <span className="num" style={{ fontSize: 15, letterSpacing: '-.01em', color: 'var(--mute)' }}>{c.lengthKm} km</span>
              </div>
              <p style={{ margin: '14px 0 0', fontSize: 24, lineHeight: 1.15, fontWeight: 600, letterSpacing: '-.02em' }}>{c.short}</p>
              <p style={{ margin: '6px 0 0', fontSize: 14, color: 'var(--mute)' }}>{c.from} to {c.to}</p>
              <p style={{ margin: '14px 0 0', fontSize: 14, lineHeight: 1.5 }}>{c.note}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="features" style={SECTION}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 24, flexWrap: 'wrap' }}>
          <h2 className="kk-h2" style={{ ...H2, margin: 0, maxWidth: 720 }}><span style={{ color: 'var(--soft)' }}>Built for the worst minute</span> of winter driving.</h2>
          <p style={{ margin: 0, maxWidth: 340, fontSize: 16, lineHeight: 1.55, color: 'var(--mute)' }}>Every feature below works in the app today.</p>
        </div>
        <div style={{ marginTop: 40, display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,520px),1fr))', gap: 16 }}>
          <div className="card lift" style={{ padding: 28, borderRadius: 28 }}>
            <span className="pill" style={{ height: 30, background: 'var(--amberBg)', borderColor: 'var(--amberBg)', color: 'var(--amberInk)', fontWeight: 600 }}>Trucks &amp; buses first</span>
            <p style={{ ...H3, margin: '16px 0 0' }}>Heavy vehicles hear it earlier</p>
            <div style={{ marginTop: 24, display: 'flex', flexDirection: 'column', gap: 14 }}>
              {[{ k: 'Truck', p: 100, m: '1,200 m', c: '#F4A81D', d: 0 }, { k: 'Bus', p: 83, m: '1,000 m', c: '#7FA7D9', d: 0.15 }, { k: 'Car', p: 42, m: '500 m', c: '#16130F', d: 0.3 }, { k: 'Bike', p: 42, m: '500 m', c: '#A39A8E', d: 0.45 }].map((r) => (
                <div key={r.k} style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <span style={{ width: 52, fontSize: 14, color: 'var(--mute)' }}>{r.k}</span>
                  <div style={{ flex: 1, height: 14, borderRadius: 999, background: 'var(--paper)', overflow: 'hidden' }}><div className="grow" style={{ width: `${r.p}%`, height: '100%', borderRadius: 999, background: r.c, animationDelay: `${r.d}s` }} /></div>
                  <span className="num" style={{ width: 72, textAlign: 'right', fontSize: 15, letterSpacing: '-.02em' }}>{r.m}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="card lift" style={{ padding: 28, borderRadius: 28, display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ flex: '1 1 220px' }}>
              <span className="pill" style={{ height: 30, background: 'var(--paper)', fontWeight: 600 }}>AI fog vision</span>
              <p style={{ ...H3, margin: '16px 0 0' }}>The camera reads the fog</p>
              <p style={BODY}>Amazon Bedrock estimates visibility from one road photo and sets a new safe speed.</p>
            </div>
            <div style={{ position: 'relative', width: 220, height: 150, borderRadius: 18, overflow: 'hidden', background: '#C9CFD3' }}>
              <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '44%', background: '#8E949B' }} />
              <div style={{ position: 'absolute', left: '47%', bottom: 0, width: '6%', height: '44%', background: '#6F757D' }} />
              <div style={{ position: 'absolute', inset: 0, background: 'rgba(242,237,230,.72)' }} />
              <div className="scan" style={{ position: 'absolute', left: 0, right: 0, height: 2, background: 'var(--hazard)' }} />
              <span className="num" style={{ position: 'absolute', left: 10, bottom: 10, padding: '6px 12px', borderRadius: 999, background: 'var(--ink)', color: '#FFFFFF', fontSize: 13, letterSpacing: '-.01em' }}>{vis} m · dense</span>
            </div>
          </div>
          <div className="card lift" style={{ padding: 28, borderRadius: 28 }}>
            <span className="pill" style={{ height: 30, background: 'var(--clearBg)', borderColor: 'var(--clearBg)', color: 'var(--clear)', fontWeight: 600 }}>Voice co-pilot</span>
            <p style={{ ...H3, margin: '16px 0 0' }}>Ask in Hindi, hear it in Hindi</p>
            <div className="hi" style={{ marginTop: 20, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <span style={{ alignSelf: 'flex-end', padding: '11px 16px', borderRadius: '18px 18px 4px 18px', background: 'var(--ink)', color: '#FFFFFF', fontSize: 15 }}>कितना कोहरा है आगे?</span>
              <div style={{ alignSelf: 'flex-start', display: 'flex', alignItems: 'center', gap: 12, padding: '11px 16px', borderRadius: '18px 18px 18px 4px', background: 'var(--paper)' }}>
                <div aria-hidden="true" style={{ display: 'flex', gap: 3, alignItems: 'center', height: 22 }}>{[0, 0.12, 0.24, 0.36, 0.48, 0.6, 0.72, 0.2, 0.44, 0.68].map((d, i) => <span key={i} className="bar" style={{ width: 3, height: 22, borderRadius: 2, background: 'var(--clear)', animationDelay: `${d}s` }} />)}</div>
                <span style={{ fontSize: 15 }}>दृश्यता लगभग 40 मीटर है। 30 से ज़्यादा न चलाइए।</span>
              </div>
            </div>
          </div>
          <div className="card lift" style={{ padding: 28, borderRadius: 28, display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ flex: '1 1 220px' }}>
              <span className="pill" style={{ height: 30, background: 'var(--hazardBg)', borderColor: 'var(--hazardBg)', color: 'var(--hazardInk)', fontWeight: 600 }}>Crash SOS</span>
              <p style={{ ...H3, margin: '16px 0 0' }}>Help knows the exact km</p>
              <p style={BODY}>After a crash, a 10 second &quot;I&apos;m OK&quot; countdown. Then the control room gets the km and the nearest hospital.</p>
            </div>
            <div style={{ position: 'relative', width: 132, height: 132 }}>
              <svg viewBox="0 0 132 132" width="132" height="132" aria-hidden="true">
                {Array.from({ length: 40 }, (_, i) => <line key={i} x1="66" y1="8" x2="66" y2={i % 5 === 0 ? 22 : 17} stroke={i < Math.round((sosLeft / 10) * 40) ? '#E5482A' : '#E1D9CE'} strokeWidth="3" strokeLinecap="round" transform={`rotate(${i * 9} 66 66)`} />)}
              </svg>
              <span className="num" style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 40 }}>{sosLeft}</span>
            </div>
          </div>
        </div>
      </section>

      <section id="why" style={SECTION}>
        <div style={{ borderRadius: 40, background: 'var(--ink)', color: '#F2EDE6', padding: '64px 56px' }}>
          <p style={{ margin: 0, fontSize: 12, fontWeight: 600, letterSpacing: '.08em', color: '#F4A81D' }}>16 DEC 2025 · 4:30 AM · YAMUNA EXPRESSWAY, MATHURA</p>
          <h2 style={{ margin: '16px 0 0', maxWidth: 900, fontSize: 40, lineHeight: 1.12, fontWeight: 500, letterSpacing: '-.03em' }}>Buses and cars piled up in dense fog and caught fire. <span style={{ color: '#E5482A' }}>13 people died.</span> Nobody behind could see the first stop.</h2>
          <div aria-hidden="true" style={{ marginTop: 44, height: 120, display: 'flex', alignItems: 'flex-end', gap: 6 }}>
            {Array.from({ length: 40 }, (_, i) => { const without = i < 20, lit = i < tl; return <span key={i} style={{ flex: 1, height: without ? (lit ? 40 + (i % 5) * 16 : 18) : lit ? 26 : 18, borderRadius: 999, background: lit ? (without ? '#E5482A' : '#1E8A5A') : '#3A342D', transition: 'background .3s,height .3s' }} />; })}
          </div>
          <div style={{ marginTop: 14, display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', fontSize: 13, color: '#A39A8E' }}><span>Without warning: every second, another crash</span><span>With Kohra Kavach: everyone warned at once</span></div>
        </div>
      </section>

      <section style={SECTION}>
        <p className="label" style={{ margin: '0 0 20px' }}>Built on AWS</p>
        <div style={{ overflow: 'hidden', borderRadius: 999 }}>
          <div className="marq" style={{ display: 'flex', width: 'max-content', gap: 10 }}>
            {[...AWS, ...AWS].map(([n, r, c], i) => <span key={i} className="pill" style={{ height: 44, fontSize: 15 }}><span className="dot" style={{ background: c }} />{n}<span style={{ color: 'var(--mute)', fontSize: 13 }}>{r}</span></span>)}
          </div>
        </div>
      </section>

      <section style={SECTION}>
        <div className="card" style={{ borderRadius: 40, padding: '88px 32px', textAlign: 'center' }}>
          <h2 className="kk-h2" style={{ margin: 0, fontSize: 72, lineHeight: 0.98, fontWeight: 600, letterSpacing: '-.045em' }}><span style={{ color: 'var(--soft)' }}>Fog season is here.</span><br />Be seen before it&apos;s too late.</h2>
          <div style={{ marginTop: 32, display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
            <Link href="/drive/" className="btn btn-ink">Start driving</Link>
            <Link href="/control/" className="btn btn-card">Open the control room</Link>
          </div>
        </div>
      </section>

      <footer style={{ maxWidth: 1240, margin: '0 auto', padding: '40px 32px 48px', display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', fontSize: 13, color: 'var(--mute)' }}>
        <span>Kohra Kavach · <span className="hi">कोहरा कवच</span></span>
        <span>Never touch your phone while driving. Warnings are spoken.</span>
      </footer>
    </div>
  );
}

function floatStyle(extra: React.CSSProperties): React.CSSProperties {
  return { position: 'absolute', background: 'var(--card)', border: '1px solid var(--line)', borderRadius: 22, padding: '14px 16px', boxShadow: '0 18px 40px rgba(22,19,15,.08)', display: 'flex', alignItems: 'center', gap: 12, ...extra };
}
function iconBox(bg: string): React.CSSProperties {
  return { width: 40, height: 40, borderRadius: 12, background: bg, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flex: 'none' };
}
function tagStyle(g: { l: number; t: number; bg: string; fg: string }): React.CSSProperties {
  return { position: 'absolute', left: `${g.l}%`, top: `${g.t}%`, transform: 'translate(-50%,-140%)', padding: '5px 10px', borderRadius: 999, background: g.bg, color: g.fg, fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', boxShadow: '0 8px 18px rgba(22,19,15,.12)' };
}
function MapBackdrop() {
  return (
    <>
      <path d="M0 0H1000V620H0Z" fill="#ECE5D6" />
      <path d="M40 420 C 140 380 220 470 320 520 S 470 610 520 640 L 0 640 Z" fill="#E4DBC8" />
      <path d="M620 -10 C 700 60 760 40 860 90 S 1010 120 1010 120 L 1010 -10 Z" fill="#E4DBC8" />
      <path d="M560 470 C 640 450 720 520 760 600 L 900 640 L 980 520 C 900 470 760 420 660 430 Z" fill="#E6DED0" />
      <path d="M-20 300 C 120 280 200 360 260 440 S 380 600 420 650" fill="none" stroke="#BCD5D6" strokeWidth="26" strokeLinecap="round" />
      <path d="M520 -20 C 540 120 600 200 700 230 S 880 260 1020 330" fill="none" stroke="#F2C25A" strokeWidth="5" strokeLinecap="round" />
      <path d="M120 640 C 200 520 300 470 420 430" fill="none" stroke="#F2C25A" strokeWidth="4" strokeLinecap="round" />
    </>
  );
}
function Vehicle({ x, y, a, len, fill }: { x: number; y: number; a: number; len: number; fill: string }) {
  return (
    <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${a.toFixed(1)})`}>
      <rect x={-len / 2} y="-7" width={len} height="14" rx="4" fill={fill} stroke="#16130F" strokeOpacity=".25" strokeWidth="1" />
      <rect x={len / 2 - 6} y="-5" width="4" height="10" rx="1.5" fill="#16130F" fillOpacity=".55" />
    </g>
  );
}

'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { GeoJSONSource, Map as MapLibre } from 'maplibre-gl';
import { CORRIDORS, corridorOf, kmLabel, pointAtChainage, type Alert, type Corridor, type Telemetry } from '@kk/core';
import { connectIot, newId, type IotConnection } from '@/lib/iot';
import { loadConfig } from '@/lib/config';
import { beep, unlockAudio } from '@/lib/alarm';
import { TrafficSim } from '@/lib/sim';
import { liveFog, liveTraffic, fogColor, fogLabel, type FogPoint, type Traffic } from '@/lib/live';
import { Logo, Wordmark } from '@/lib/ui';

interface HazardMsg {
  type: 'hazard';
  hazard: { id: string; road?: string; km: string; lat: number; lon: number; kind: string; vehicleType?: string; ts: number; chainageM: number; sourceVid?: string };
  warned: number;
  critical: number;
  latencyMs: number;
}
interface SosMsg { vid: string; type: string; road?: string; km: string; lat: number; lon: number; ts: number; hospital: { name: string; city: string; distanceKm: number } }
interface Seen extends Telemetry { road?: string; seenAt: number; alertedUntil?: number }
interface Feed { id: string; tag: string; text: string; right: string; bg: string; fg: string; road: string; sim: boolean }
type DataMode = 'demo' | 'live';

const COLORS: Record<string, string> = { car: '#FFFFFF', bike: '#FFFFFF', truck: '#F4A81D', bus: '#7FA7D9' };
const TILE = (layer: string) => `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/${layer}/MapServer/tile/{z}/{y}/{x}`;
const line = (c: Corridor) => ({ type: 'Feature' as const, properties: { id: c.id }, geometry: { type: 'LineString' as const, coordinates: c.road.pts.map((p) => [p.lon, p.lat]) } });
const bounds = (c: Corridor): [[number, number], [number, number]] => {
  const lons = c.road.pts.map((p) => p.lon), lats = c.road.pts.map((p) => p.lat);
  return [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
};
const BARS = 16;

export default function ControlPage() {
  const mapDiv = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibre | null>(null);
  const vehicles = useRef(new Map<string, Seen>());
  const hazardsRef = useRef<(HazardMsg & { sim: boolean })[]>([]);
  const connRef = useRef<IotConnection | null>(null);
  const simRef = useRef<TrafficSim | null>(null);
  const roadRef = useRef('yamuna');
  const modeRef = useRef<DataMode>('demo');
  const warnCount = useRef(new Map<string, number>());

  const [roadId, setRoadId] = useState('yamuna');
  const [dataMode, setDataMode] = useState<DataMode>('demo');
  const [status, setStatus] = useState('connecting');
  const [cfgMode, setCfgMode] = useState<'local' | 'aws'>('local');
  const [count, setCount] = useState(0);
  const [hazardCount, setHazardCount] = useState(0);
  const [warnings, setWarnings] = useState(0);
  const [latency, setLatency] = useState<number | null>(null);
  const [series, setSeries] = useState({ veh: [] as number[], warn: [] as number[], lat: [] as number[] });
  const [feed, setFeed] = useState<Feed[]>([]);
  const [sos, setSos] = useState<SosMsg[]>([]);
  const [simOn, setSimOn] = useState(false);
  const [fog, setFog] = useState<FogPoint[]>([]);
  const [traffic, setTraffic] = useState<Traffic | null>(null);
  const [driverFog, setDriverFog] = useState<Record<string, { visibilityM: number; km: string; ts: number }>>({});

  const corridor = corridorOf(roadId);
  roadRef.current = roadId;
  modeRef.current = dataMode;

  const push = (f: Omit<Feed, 'id'>) => setFeed((l) => [{ ...f, id: `${Date.now()}-${Math.random()}` }, ...l].slice(0, 40));

  // Map, MQTT and the redraw loop: set up once.
  useEffect(() => {
    let conn: IotConnection | undefined;
    let map: MapLibre | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    let cancelled = false;
    const q = new URLSearchParams(window.location.search).get('road');
    if (q && CORRIDORS.some((c) => c.id === q)) { roadRef.current = q; setRoadId(q); }

    (async () => {
      const maplibre = (await import('maplibre-gl')).default;
      if (cancelled || !mapDiv.current) return;
      const start = corridorOf(roadRef.current);
      map = new maplibre.Map({
        container: mapDiv.current,
        style: {
          version: 8,
          sources: {
            base: { type: 'raster', tiles: [TILE('World_Light_Gray_Base')], tileSize: 256, maxzoom: 16, attribution: 'Esri, HERE, Garmin, © OpenStreetMap contributors' },
            labels: { type: 'raster', tiles: [TILE('World_Light_Gray_Reference')], tileSize: 256, maxzoom: 16 }
          },
          layers: [
            { id: 'paper', type: 'background', paint: { 'background-color': '#ECE5D6' } },
            { id: 'base', type: 'raster', source: 'base', paint: { 'raster-opacity': 0.62, 'raster-saturation': -0.4 } },
            { id: 'labels', type: 'raster', source: 'labels', paint: { 'raster-opacity': 0.85 } }
          ]
        },
        bounds: bounds(start),
        fitBoundsOptions: { padding: { top: 140, bottom: 90, left: 60, right: 60 } },
        attributionControl: { compact: true }
      });
      mapRef.current = map;
      map.on('load', () => {
        if (!map) return;
        map.addSource('others', { type: 'geojson', data: { type: 'FeatureCollection', features: CORRIDORS.map(line) } });
        map.addLayer({ id: 'others', type: 'line', source: 'others', paint: { 'line-color': '#16130F', 'line-width': 3, 'line-opacity': 0.18 } });
        map.addSource('road', { type: 'geojson', data: line(corridorOf(roadRef.current)) });
        map.addLayer({ id: 'road-edge', type: 'line', source: 'road', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#16130F', 'line-opacity': 0.55, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 8, 13, 28] } });
        map.addLayer({ id: 'road', type: 'line', source: 'road', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#FFFFFF', 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 5, 13, 20] } });
        map.addLayer({ id: 'road-mid', type: 'line', source: 'road', paint: { 'line-color': '#16130F', 'line-opacity': 0.5, 'line-width': 1.4, 'line-dasharray': [4, 4] } });
        map.addSource('incidents', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({ id: 'incidents', type: 'circle', source: 'incidents', paint: { 'circle-radius': 7, 'circle-color': '#F4A81D', 'circle-stroke-color': '#16130F', 'circle-stroke-width': 2 } });
        map.addSource('hazards', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({ id: 'hazard-ring', type: 'circle', source: 'hazards', paint: { 'circle-radius': 22, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#E5482A', 'circle-stroke-width': 3, 'circle-stroke-opacity': 0.8 } });
        map.addLayer({ id: 'hazard', type: 'circle', source: 'hazards', paint: { 'circle-radius': 8, 'circle-color': '#E5482A', 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 2 } });
        map.addSource('vehicles', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({ id: 'vehicles', type: 'circle', source: 'vehicles', paint: { 'circle-radius': ['case', ['get', 'heavy'], 8, 6], 'circle-color': ['get', 'color'], 'circle-stroke-color': '#16130F', 'circle-stroke-width': 1.6 } });
      });

      // Redraw twice a second, pulse the hazard rings, keep the small charts moving.
      let phase = 0, tick = 0, lastWarn = 0;
      timer = setInterval(() => {
        const now = Date.now();
        const road = roadRef.current, demo = modeRef.current === 'demo';
        for (const [k, v] of vehicles.current) if (now - v.seenAt > 20000) vehicles.current.delete(k);
        const shown = [...vehicles.current.values()].filter((v) => (v.road ?? 'yamuna') === road && (demo || !v.sim));
        hazardsRef.current = hazardsRef.current.filter((h) => now - h.hazard.ts < 3 * 60000);
        const hz = hazardsRef.current.filter((h) => (h.hazard.road ?? 'yamuna') === road && (demo || !h.sim));
        setCount(shown.length);
        setHazardCount(hz.length);
        if (++tick % 4 === 0) {
          const w = warnCount.current.get(road) ?? 0;
          setSeries((s) => ({ ...s, veh: [...s.veh, shown.length].slice(-BARS), warn: [...s.warn, Math.max(0, w - lastWarn)].slice(-BARS) }));
          lastWarn = w;
        }
        if (!map?.isStyleLoaded()) return;
        (map.getSource('vehicles') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: shown.map((v) => ({ type: 'Feature', properties: { color: v.alertedUntil && v.alertedUntil > now ? '#E5482A' : COLORS[v.type] ?? '#FFFFFF', heavy: v.type === 'truck' || v.type === 'bus' }, geometry: { type: 'Point', coordinates: [v.lon, v.lat] } })) });
        (map.getSource('hazards') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: hz.map((h) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [h.hazard.lon, h.hazard.lat] } })) });
        phase = (phase + 1) % 6;
        if (map.getLayer('hazard-ring')) {
          map.setPaintProperty('hazard-ring', 'circle-radius', 12 + phase * 6);
          map.setPaintProperty('hazard-ring', 'circle-stroke-opacity', 1 - phase / 6);
        }
      }, 500);

      // First load from the API, then live over MQTT.
      const cfg = await loadConfig().catch(() => null);
      if (cfg) setCfgMode(cfg.mode);
      try {
        if (!cfg) throw new Error('config.json missing');
        const s = await fetch(`${cfg.apiUrl}/state`).then((r) => r.json());
        for (const v of s.vehicles ?? []) vehicles.current.set(v.vid, { ...v, seenAt: Date.now() });
      } catch { /* empty start is fine */ }

      try {
        conn = await connectIot(newId('ctrl'), (st) => setStatus(st));
        connRef.current = conn;
        conn.client.subscribe(['kk/telemetry/+', 'kk/hazards/+', 'kk/alerts/+', 'kk/sos/+', 'kk/fog/+'], { qos: 0 });
        conn.client.on('message', (topic, buf) => {
          let m: unknown;
          try { m = JSON.parse(buf.toString()); } catch { return; }
          if (topic.startsWith('kk/telemetry/')) {
            const t = m as Seen;
            const prev = vehicles.current.get(t.vid);
            vehicles.current.set(t.vid, { ...t, seenAt: Date.now(), alertedUntil: prev?.alertedUntil });
          } else if (topic.startsWith('kk/hazards/')) {
            const h = m as HazardMsg;
            const road = h.hazard.road ?? topic.split('/')[2] ?? 'yamuna';
            const src = h.hazard.sourceVid ?? '';
            const sim = !!vehicles.current.get(src)?.sim || src.startsWith('sim-');
            hazardsRef.current = [{ ...h, hazard: { ...h.hazard, road }, sim }, ...hazardsRef.current];
            if (road === roadRef.current && (modeRef.current === 'demo' || !sim)) {
              beep(2, 660);
              setLatency(h.latencyMs);
              setSeries((s) => ({ ...s, lat: [...s.lat, h.latencyMs].slice(-BARS) }));
            }
            const what = h.hazard.kind === 'crash' ? 'CRASH' : h.hazard.kind === 'stop' ? 'STOP' : 'BRAKE';
            push({ tag: what, text: `${cap(h.hazard.vehicleType ?? 'vehicle')} ${h.hazard.kind === 'stop' ? 'stopped' : h.hazard.kind === 'crash' ? 'crashed' : 'braked hard'} at ${h.hazard.km} · ${h.warned} warned`, right: `${h.latencyMs} ms`, bg: what === 'BRAKE' ? '#FCEBC8' : '#FADCD3', fg: what === 'BRAKE' ? '#7A4A00' : '#B8321A', road, sim });
          } else if (topic.startsWith('kk/alerts/')) {
            const a = m as Alert;
            const v = vehicles.current.get(a.vid);
            if (v) v.alertedUntil = Date.now() + 12000;
            simRef.current?.onAlert(a);
            const road = v?.road ?? 'yamuna';
            warnCount.current.set(road, (warnCount.current.get(road) ?? 0) + 1);
            if (road === roadRef.current) setWarnings(warnCount.current.get(road) ?? 0);
          } else if (topic.startsWith('kk/fog/')) {
            const f = m as { visibilityM: number; level: string; km: string; source: string; road?: string; ts?: number };
            const road = f.road ?? topic.split('/')[2] ?? 'yamuna';
            setDriverFog((d) => ({ ...d, [road]: { visibilityM: f.visibilityM, km: f.km, ts: f.ts ?? Date.now() } }));
            push({ tag: 'FOG', text: `Driver photo at ${f.km}: ${f.visibilityM} m, ${f.level}`, right: f.source === 'bedrock' ? 'Bedrock' : 'device', bg: '#E8E1D7', fg: '#16130F', road, sim: false });
          } else if (topic.startsWith('kk/sos/')) {
            const s = m as SosMsg;
            setSos((l) => [s, ...l.filter((x) => x.vid !== s.vid)].slice(0, 6));
            beep(4, 990);
            push({ tag: 'SOS', text: `No response after crash at ${s.km} · nearest ${s.hospital.name}`, right: `${s.hospital.distanceKm} km`, bg: '#16130F', fg: '#FFFFFF', road: s.road ?? 'yamuna', sim: false });
          }
        });
      } catch (e) {
        setStatus(`error: ${(e as Error).message}`);
      }
    })();

    return () => { cancelled = true; clearInterval(timer); simRef.current?.stop(); conn?.close(); map?.remove(); };
  }, []);

  // Switching expressway: redraw the road, fly to it, reload live fog and traffic.
  useEffect(() => {
    const c = corridorOf(roadId);
    const url = new URL(window.location.href);
    url.searchParams.set('road', roadId);
    window.history.replaceState(null, '', url.toString());
    setWarnings(warnCount.current.get(roadId) ?? 0);
    setLatency(null);
    setSeries({ veh: [], warn: [], lat: [] });
    if (simRef.current?.running && simRef.current.roadId !== roadId) { simRef.current.stop(); setSimOn(false); }
    const map = mapRef.current;
    if (map?.isStyleLoaded()) {
      (map.getSource('road') as GeoJSONSource | undefined)?.setData(line(c));
      map.fitBounds(bounds(c), { padding: { top: 140, bottom: 90, left: 60, right: 60 }, duration: 1600 });
    }
    let stop = false;
    const load = async () => {
      liveFog(c.towns).then((f) => { if (!stop) setFog(f); }).catch(() => { if (!stop) setFog(c.towns.map((t) => ({ ...t, visibilityM: null }))); });
      liveTraffic(c.id).then((t) => {
        if (stop) return;
        setTraffic(t);
        const m = mapRef.current;
        (m?.getSource('incidents') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: t.incidents.map((i) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [i.lon, i.lat] } })) });
        for (const i of t.incidents.slice(0, 3)) push({ tag: i.kind.toUpperCase().slice(0, 8), text: `${i.km} · ${i.text || 'reported by TomTom'}`, right: 'TomTom', bg: '#FCEBC8', fg: '#7A4A00', road: c.id, sim: false });
      }).catch(() => { if (!stop) setTraffic(null); });
    };
    setFog([]);
    setTraffic(null);
    void load();
    const id = setInterval(load, 10 * 60000);
    return () => { stop = true; clearInterval(id); };
  }, [roadId]);

  function pickMode(m: DataMode) {
    setDataMode(m);
    if (m === 'live' && simRef.current?.running) { simRef.current.stop(); setSimOn(false); }
  }

  function toggleTraffic() {
    unlockAudio();
    if (!connRef.current) return;
    if (simRef.current?.running) { simRef.current.stop(); setSimOn(false); return; }
    const c = connRef.current;
    simRef.current = new TrafficSim(corridor, (t, p) => c.publish(t, p));
    simRef.current.start();
    setSimOn(true);
    const p = pointAtChainage(corridor.road, corridor.demoKm * 1000 + 1200);
    mapRef.current?.flyTo({ center: [p.lon, p.lat], zoom: 13.2, duration: 2200, padding: { top: 180, bottom: 80, left: 40, right: 40 } });
    push({ tag: 'DEMO', text: `Demo traffic started on the ${corridor.short} · 12 vehicles`, right: kmLabel(corridor.demoKm * 1000), bg: '#E8E1D7', fg: '#16130F', road: corridor.id, sim: true });
  }

  function zoom(d: number) { const m = mapRef.current; if (m) m.easeTo({ zoom: m.getZoom() + d, duration: 300 }); }
  function fit() { mapRef.current?.fitBounds(bounds(corridor), { padding: { top: 140, bottom: 90, left: 60, right: 60 }, duration: 1200 }); }

  const live = status === 'live';
  const demo = dataMode === 'demo';
  const now = Date.now();
  const photo = driverFog[roadId] && now - driverFog[roadId].ts < 10 * 60000 ? driverFog[roadId] : null;
  const fogVals = fog.map((f) => f.visibilityM).filter((v): v is number => v != null);
  const lowest = photo ? photo.visibilityM : demo ? 40 : fogVals.length ? Math.min(...fogVals) : null;
  const roadSos = sos.filter((s) => (s.road ?? 'yamuna') === roadId && now - s.ts < 15 * 60000);
  const shownFeed = feed.filter((f) => f.road === roadId && (demo || !f.sim));
  const tp = (name: string) => traffic?.points.find((p) => p.name === name);

  const kpis = [
    { k: 'Vehicles live', v: String(count), u: '', c: '#1E8A5A', bars: series.veh, hot: () => false },
    { k: 'Warnings sent', v: String(warnings), u: '', c: '#E5482A', bars: series.warn, hot: (b: number) => b > 0 },
    { k: 'Brake to warning', v: latency == null ? '–' : String(latency), u: latency == null ? '' : ' ms', c: '#F4A81D', bars: series.lat, hot: () => false },
    { k: demo && !photo ? 'Visibility · demo' : photo ? 'Visibility · photo' : 'Lowest visibility', v: lowest == null ? '–' : lowest >= 1000 ? (lowest / 1000).toFixed(1) : String(lowest), u: lowest == null ? '' : lowest >= 1000 ? ' km' : ' m', c: fogColor(lowest), bars: fogVals.map((v) => Math.min(1000, v)), hot: (b: number) => b < 200 }
  ];

  return (
    <main onClick={unlockAudio} className="kc">
      <style>{`
        .kc{height:100dvh;padding:16px;display:grid;grid-template-columns:minmax(0,1fr) 384px;gap:16px;overflow:hidden}
        .kc-aside{display:flex;flex-direction:column;gap:12px;min-height:0;overflow:hidden}
        .kc .icon{width:44px;height:44px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;background:var(--card);border:1px solid var(--line);color:var(--ink)}
        @media (max-height:820px){.kc-spark{display:none!important}.kc-kpi{padding:14px 16px!important}.kc-kpi .num{font-size:36px!important}}
        @media (max-width:1000px){.kc{height:auto;min-height:100dvh;grid-template-columns:1fr;overflow:visible}.kc-map{height:70vh}.kc-aside{overflow:visible}}
      `}</style>

      <div className="card kc-map" style={{ position: 'relative', padding: 10, borderRadius: 32, minHeight: 0 }}>
        <div style={{ position: 'relative', height: '100%', borderRadius: 24, overflow: 'hidden', background: '#ECE5D6' }}>
          <div ref={mapDiv} style={{ position: 'absolute', inset: 0 }} aria-label={`Live map of the ${corridor.name}`} />

          <div style={{ position: 'absolute', left: 16, top: 16, display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'flex-start', maxWidth: 'calc(100% - 100px)' }}>
            <Link href="/" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 14px 8px 8px', borderRadius: 999, background: 'var(--card)', border: '1px solid var(--line)' }}><Logo size={30} /><Wordmark size={16} /><span style={{ fontSize: 13, color: 'var(--mute)', fontWeight: 500 }}>Control room</span></Link>
            <div style={{ padding: '12px 18px 14px', borderRadius: 20, background: 'var(--card)', border: '1px solid var(--line)' }}>
              <label htmlFor="road" className="label" style={{ display: 'block', fontSize: 11 }}>Expressway</label>
              <select id="road" className="select" value={roadId} onChange={(e) => setRoadId(e.target.value)} style={{ marginTop: 2, fontSize: 22, letterSpacing: '-.02em', maxWidth: '100%' }}>
                {CORRIDORS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--mute)' }}>{corridor.from} to {corridor.to} · {corridor.lengthKm} km · {demo ? 'demo traffic' : 'live data only'}</p>
            </div>
          </div>

          <div style={{ position: 'absolute', right: 16, top: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <button className="icon" onClick={fit} aria-label="Show the whole expressway"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg></button>
            <button className="icon" onClick={() => zoom(1)} aria-label="Zoom in"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button>
            <button className="icon" onClick={() => zoom(-1)} aria-label="Zoom out"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14" /></svg></button>
          </div>

          <div style={{ position: 'absolute', left: 16, bottom: 16, display: 'flex', alignItems: 'center', gap: 12, padding: demo ? '8px 8px 8px 18px' : '12px 18px', borderRadius: 999, background: 'var(--card)', border: '1px solid var(--line)', fontSize: 14, fontWeight: 600 }}>
            <span className={live ? 'blink dot' : 'dot'} style={{ background: live ? '#1E8A5A' : '#F4A81D' }} />
            <span>{count} {demo ? 'vehicles' : 'real phones'} live</span><span style={{ color: 'var(--mute)', fontWeight: 500 }}>· {hazardCount} hazard{hazardCount === 1 ? '' : 's'}</span>
            {demo && <button className="btn btn-ink" onClick={toggleTraffic} disabled={!live} style={{ height: 36, padding: '0 16px', fontSize: 13 }}>{simOn ? 'Stop traffic' : 'Start traffic'}</button>}
            {!live && <span style={{ color: 'var(--mute)', fontWeight: 500 }}>{status}</span>}
          </div>

          {roadSos.length > 0 && (
            <div className="in" style={{ position: 'absolute', right: 16, bottom: 16, width: 320, padding: 18, borderRadius: 24, background: 'var(--ink)', color: '#FFFFFF', boxShadow: '0 18px 40px rgba(22,19,15,.25)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><span className="label" style={{ color: '#F4A81D' }}>SOS · no response</span><span className="blink dot" style={{ width: 10, height: 10, background: '#E5482A' }} /></div>
              <p style={{ margin: '8px 0 0', fontSize: 20, fontWeight: 600, letterSpacing: '-.02em' }}>{cap(roadSos[0].type)} crashed at {roadSos[0].km}</p>
              <p style={{ margin: '4px 0 0', fontSize: 14, color: '#C9C1B6' }}>Nearest: {roadSos[0].hospital.name}, {roadSos[0].hospital.city} · about {roadSos[0].hospital.distanceKm} km</p>
              <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
                <a href="tel:112" style={{ padding: '9px 14px', borderRadius: 999, background: '#E5482A', fontSize: 13, fontWeight: 600 }}>Call 112</a>
                <button onClick={() => mapRef.current?.flyTo({ center: [roadSos[0].lon, roadSos[0].lat], zoom: 14, duration: 1500 })} style={{ padding: '9px 14px', borderRadius: 999, border: 0, background: 'rgba(255,255,255,.12)', color: '#FFFFFF', fontSize: 13, fontWeight: 600 }}>Show on map</button>
              </div>
            </div>
          )}
        </div>
      </div>

      <aside className="kc-aside">
        <div role="radiogroup" aria-label="Data source" style={{ padding: 5, borderRadius: 999, background: 'var(--sunk)', display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', flex: 'none' }}>
          {(['demo', 'live'] as DataMode[]).map((m) => (
            <button key={m} role="radio" aria-checked={dataMode === m} onClick={() => pickMode(m)} style={{ height: 44, borderRadius: 999, border: 0, fontSize: 14, fontWeight: 600, background: dataMode === m ? 'var(--card)' : 'transparent', color: dataMode === m ? 'var(--ink)' : 'var(--mute)', transition: 'background .2s' }}>{m === 'demo' ? 'Demo · simulated' : 'Live · real phones'}</button>
          ))}
        </div>
        {demo ? (
          <div style={{ display: 'flex', gap: 8, flex: 'none' }}>
            <button className="btn btn-ink" onClick={toggleTraffic} disabled={!live} style={{ flex: 1, height: 52, fontSize: 15 }}>{simOn ? 'Stop traffic' : 'Start traffic'}</button>
            <button className="btn btn-hazard" onClick={() => { unlockAudio(); simRef.current?.incident(); }} disabled={!simOn} style={{ flex: 1, height: 52, fontSize: 15 }}>Trigger incident</button>
          </div>
        ) : (
          <div className="card in" style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 12, flex: 'none' }}>
            <span className="blink dot" style={{ width: 10, height: 10, background: 'var(--clear)' }} />
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.4 }}><b>Live data only.</b> <span style={{ color: 'var(--mute)' }}>Phones running Kohra Kavach on this road, live fog and live traffic.</span></p>
          </div>
        )}

        <div className="card" style={{ padding: '14px 18px', flex: 'none' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <p style={{ margin: 0, fontSize: 16, fontWeight: 600, letterSpacing: '-.02em' }}>Along the road now</p>
            <span style={{ fontSize: 12, color: 'var(--mute)' }}>fog · traffic speed</span>
          </div>
          <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 7 }}>
            {(fog.length ? fog : corridor.towns.map((t) => ({ ...t, visibilityM: null as number | null }))).map((f) => {
              const p = tp(f.name);
              const ratio = p && p.freeKmh ? p.currentKmh / p.freeKmh : null;
              return (
                <div key={f.name} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ width: 104, fontSize: 13, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{f.name}</span>
                  <div style={{ flex: 1, height: 10, borderRadius: 999, background: 'var(--paper)', overflow: 'hidden' }}><div style={{ height: '100%', width: `${f.visibilityM == null ? 0 : Math.max(4, Math.min(100, f.visibilityM / 10))}%`, borderRadius: 999, background: fogColor(f.visibilityM), transition: 'width .6s' }} /></div>
                  <span className="num" style={{ width: 52, textAlign: 'right', fontSize: 13, letterSpacing: '-.01em' }}>{fog.length ? fogLabel(f.visibilityM) : '…'}</span>
                  <span className="num" title={p ? `normal ${p.freeKmh} km/h` : undefined} style={{ width: 62, textAlign: 'right', fontSize: 13, letterSpacing: '-.01em', color: p?.closed ? '#B8321A' : ratio == null ? 'var(--soft)' : ratio < 0.5 ? '#B8321A' : ratio < 0.8 ? '#7A4A00' : '#1E8A5A' }}>{p?.closed ? 'closed' : p ? `${p.currentKmh} km/h` : '–'}</span>
                </div>
              );
            })}
          </div>
          <p style={{ margin: '10px 0 0', paddingTop: 10, borderTop: '1px solid var(--line)', fontSize: 12, lineHeight: 1.45, color: 'var(--mute)' }}>
            {trafficNote(traffic, cfgMode)}
          </p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 12, flex: 'none' }}>
          {kpis.map((k) => {
            const max = Math.max(1, ...k.bars);
            return (
              <div key={k.k} className="card kc-kpi" style={{ padding: '16px 18px 14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}><span style={{ fontSize: 13, fontWeight: 500, color: 'var(--mute)', whiteSpace: 'nowrap' }}>{k.k}</span><span className="dot" style={{ background: k.c }} /></div>
                <p className="num" style={{ margin: '8px 0 0', fontSize: 42, lineHeight: 1 }}>{k.v}<span style={{ fontSize: 17, color: 'var(--soft)', letterSpacing: '-.02em' }}>{k.u}</span></p>
                <div className="kc-spark" aria-hidden="true" style={{ marginTop: 10, display: 'flex', gap: 3, alignItems: 'flex-end', height: 22 }}>
                  {Array.from({ length: BARS }, (_, i) => { const b = k.bars[k.bars.length - BARS + i]; return <span key={i} style={{ flex: 1, height: b == null ? 4 : Math.max(4, Math.round((b / max) * 22)), borderRadius: 2, background: b == null ? '#EFE9E1' : k.hot(b) ? k.c : '#D9D1C5', transition: 'height .3s' }} />; })}
                </div>
              </div>
            );
          })}
        </div>

        <div className="card" style={{ flex: 1, minHeight: 0, padding: '14px 16px', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flex: 'none' }}><p style={{ margin: 0, fontSize: 16, fontWeight: 600, letterSpacing: '-.02em' }}>Live feed</p><span style={{ fontSize: 12, color: 'var(--mute)' }}>{shownFeed.length} event{shownFeed.length === 1 ? '' : 's'}</span></div>
          <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6, minHeight: 0, overflow: 'hidden' }}>
            {shownFeed.length === 0 && <p style={{ margin: 0, fontSize: 13, lineHeight: 1.5, color: 'var(--mute)' }}>{demo ? 'Press Start traffic, then Trigger incident. Or tap Hard brake on a phone.' : 'Waiting for phones on this road. Open the driver app with Real GPS.'}</p>}
            {shownFeed.slice(0, 12).map((f) => (
              <div key={f.id} className="in" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 14, background: 'var(--paper)', flex: 'none' }}>
                <span style={{ padding: '3px 8px', borderRadius: 999, fontSize: 10, fontWeight: 700, letterSpacing: '.04em', background: f.bg, color: f.fg, flex: 'none' }}>{f.tag}</span>
                <span style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{f.text}</span>
                <span className="num" style={{ fontSize: 12, color: 'var(--mute)', letterSpacing: 0, fontWeight: 500, flex: 'none' }}>{f.right}</span>
              </div>
            ))}
          </div>
        </div>
      </aside>
    </main>
  );
}

function cap(s: string) { return s ? s[0].toUpperCase() + s.slice(1) : s; }

function trafficNote(t: Traffic | null, mode: 'local' | 'aws'): string {
  const fogSrc = 'Fog: Open-Meteo, live.';
  if (!t) return `${fogSrc} Traffic: loading…`;
  if (t.error === 'aws' || mode === 'aws') return `${fogSrc} Traffic: runs through the laptop relay for now.`;
  if (!t.key) return `${fogSrc} Traffic: add a free TomTom key in local/tomtom-key.txt to see live speeds and incidents.`;
  if (!t.ok) return `${fogSrc} Traffic: TomTom did not answer (${t.error ?? 'error'}).`;
  const age = Math.max(0, Math.round((Date.now() - t.ts) / 60000));
  const inc = t.incidents.length ? `${t.incidents.length} incident${t.incidents.length === 1 ? '' : 's'}: ${t.incidents[0].kind} at ${t.incidents[0].km}.` : 'No incidents reported.';
  return `${fogSrc} Traffic: TomTom, ${age ? `${age} min ago` : 'just now'}. ${inc}`;
}


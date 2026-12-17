'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import 'maplibre-gl/dist/maplibre-gl.css';
import { YAMUNA, kmLabel, snapToRoad, type Telemetry, type Alert } from '@kk/core';
import { connectIot, newId, type IotConnection } from '@/lib/iot';
import { loadConfig } from '@/lib/config';
import { beep, unlockAudio } from '@/lib/alarm';
import { TrafficSim } from '@/lib/sim';

interface HazardMsg {
  type: 'hazard';
  hazard: { id: string; km: string; lat: number; lon: number; kind: string; vehicleType?: string; ts: number; chainageM: number };
  warned: number;
  critical: number;
  latencyMs: number;
}
interface SosMsg {
  vid: string;
  type: string;
  km: string;
  lat: number;
  lon: number;
  ts: number;
  hospital: { name: string; city: string; distanceKm: number };
}
interface Seen extends Telemetry { seenAt: number; alertedUntil?: number; km: string }

const COLORS: Record<string, string> = { car: '#b9c7d8', bike: '#b9c7d8', truck: '#ffb547', bus: '#6f8cff' };

export default function ControlPage() {
  const mapDiv = useRef<HTMLDivElement>(null);
  const vehicles = useRef(new Map<string, Seen>());
  const hazardsRef = useRef<HazardMsg[]>([]);
  const [status, setStatus] = useState('connecting');
  const [hazards, setHazards] = useState<HazardMsg[]>([]);
  const [count, setCount] = useState(0);
  const [warnings, setWarnings] = useState(0);
  const [log, setLog] = useState<string[]>([]);
  const [sos, setSos] = useState<SosMsg[]>([]);
  const [simOn, setSimOn] = useState(false);
  const [fog, setFog] = useState<{ visibilityM: number; level: string; km: string; source: string } | null>(null);
  const connRef = useRef<IotConnection | null>(null);
  const simRef = useRef<TrafficSim | null>(null);
  const noteRef = useRef<(s: string) => void>(() => {});
  const mapRef = useRef<import('maplibre-gl').Map | null>(null);

  useEffect(() => {
    let conn: IotConnection | undefined;
    let map: import('maplibre-gl').Map | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    let cancelled = false;
    const note = (s: string) => setLog((l) => [`${new Date().toLocaleTimeString()}  ${s}`, ...l].slice(0, 40));
    noteRef.current = note;

    (async () => {
      const maplibre = (await import('maplibre-gl')).default;
      if (cancelled || !mapDiv.current) return;
      map = new maplibre.Map({
        container: mapDiv.current,
        style: {
          version: 8,
          sources: { base: { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 16, attribution: 'Esri, HERE, Garmin, © OpenStreetMap contributors' } },
          layers: [{ id: 'base', type: 'raster', source: 'base' }]
        },
        center: [77.82, 27.6],
        zoom: 8.2,
        pitch: 45,
        attributionControl: { compact: true }
      });
      mapRef.current = map;
      map.addControl(new maplibre.NavigationControl({ visualizePitch: true }), 'top-right');
      map.on('load', () => {
        if (!map) return;
        map.addSource('road', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: YAMUNA.pts.map((p) => [p.lon, p.lat]) } } });
        map.addLayer({ id: 'road-glow', type: 'line', source: 'road', paint: { 'line-color': '#ffcf99', 'line-width': 10, 'line-opacity': 0.12 } });
        map.addLayer({ id: 'road', type: 'line', source: 'road', paint: { 'line-color': '#ffcf99', 'line-width': 2.5, 'line-opacity': 0.8 } });
        map.addSource('hazards', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({ id: 'hazard-ring', type: 'circle', source: 'hazards', paint: { 'circle-radius': 22, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#ff4a3d', 'circle-stroke-width': 2, 'circle-stroke-opacity': 0.8 } });
        map.addLayer({ id: 'hazard', type: 'circle', source: 'hazards', paint: { 'circle-radius': 8, 'circle-color': '#ff4a3d' } });
        map.addSource('vehicles', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({ id: 'vehicles-glow', type: 'circle', source: 'vehicles', paint: { 'circle-radius': ['case', ['get', 'heavy'], 14, 10], 'circle-color': ['get', 'color'], 'circle-opacity': 0.25, 'circle-blur': 0.6 } });
        map.addLayer({ id: 'vehicles', type: 'circle', source: 'vehicles', paint: { 'circle-radius': ['case', ['get', 'heavy'], 7, 5], 'circle-color': ['get', 'color'], 'circle-stroke-color': '#04060a', 'circle-stroke-width': 1.5 } });
      });

      // Redraw twice a second, pulse the hazard rings.
      let phase = 0;
      timer = setInterval(() => {
        if (!map?.isStyleLoaded()) return;
        const now = Date.now();
        for (const [k, v] of vehicles.current) if (now - v.seenAt > 20000) vehicles.current.delete(k);
        setCount(vehicles.current.size);
        const vf = [...vehicles.current.values()].map((v) => ({
          type: 'Feature' as const,
          properties: { color: v.alertedUntil && v.alertedUntil > now ? '#ff4a3d' : COLORS[v.type] ?? '#b9c7d8', heavy: v.type === 'truck' || v.type === 'bus' },
          geometry: { type: 'Point' as const, coordinates: [v.lon, v.lat] }
        }));
        (map.getSource('vehicles') as import('maplibre-gl').GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: vf });
        hazardsRef.current = hazardsRef.current.filter((h) => now - h.hazard.ts < 3 * 60000);
        const hf = hazardsRef.current.map((h) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'Point' as const, coordinates: [h.hazard.lon, h.hazard.lat] } }));
        (map.getSource('hazards') as import('maplibre-gl').GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: hf });
        phase = (phase + 1) % 6;
        if (map.getLayer('hazard-ring')) {
          map.setPaintProperty('hazard-ring', 'circle-radius', 12 + phase * 6);
          map.setPaintProperty('hazard-ring', 'circle-stroke-opacity', 1 - phase / 6);
        }
      }, 500);

      // First load from the API, then live over MQTT.
      const cfg = await loadConfig().catch(() => null);
      try {
        if (!cfg) throw new Error('config.json missing');
        const r = await fetch(`${cfg.apiUrl}/state`);
        const s = await r.json();
        for (const v of s.vehicles ?? []) vehicles.current.set(v.vid, { ...v, seenAt: Date.now(), km: kmLabel(v.chainageM) });
      } catch (e) { note(`state: ${(e as Error).message}`); }

      try {
        conn = await connectIot(newId('ctrl'), (s) => { setStatus(s); if (s === 'live') note(cfg?.mode === 'local' ? 'connected to local relay' : 'connected to AWS IoT Core'); });
        connRef.current = conn;
        conn.client.subscribe(['kk/telemetry/+', 'kk/hazards/+', 'kk/alerts/+', 'kk/sos/+', 'kk/fog/+'], { qos: 0 });
        conn.client.on('message', (topic, buf) => {
          let m: unknown;
          try { m = JSON.parse(buf.toString()); } catch { return; }
          if (topic.startsWith('kk/telemetry/')) {
            const t = m as Telemetry;
            const prev = vehicles.current.get(t.vid);
            vehicles.current.set(t.vid, { ...t, seenAt: Date.now(), alertedUntil: prev?.alertedUntil, km: kmLabel(snapToRoad(YAMUNA, t.lat, t.lon).chainageM) });
          } else if (topic.startsWith('kk/hazards/')) {
            const h = m as HazardMsg;
            hazardsRef.current = [h, ...hazardsRef.current];
            setHazards([...hazardsRef.current]);
            beep(2, 660);
            const what = h.hazard.kind === 'crash' ? 'CRASH' : h.hazard.kind === 'stop' ? 'STOPPED' : 'HARD BRAKE';
            note(`${what} ${h.hazard.km} · ${h.warned} warned · ${h.latencyMs} ms`);
          } else if (topic.startsWith('kk/alerts/')) {
            const a = m as Alert;
            const v = vehicles.current.get(a.vid);
            if (v) v.alertedUntil = Date.now() + 12000;
            simRef.current?.onAlert(a);
            setWarnings((w) => w + 1);
          } else if (topic.startsWith('kk/fog/')) {
            const f = m as { visibilityM: number; level: string; km: string; source: string };
            setFog(f);
            note(`FOG ${f.visibilityM} m · ${f.level} · ${f.km} · ${f.source === 'bedrock' ? 'Bedrock' : 'on-device'}`);
          } else if (topic.startsWith('kk/sos/')) {
            const s = m as SosMsg;
            setSos((l) => [s, ...l.filter((x) => x.vid !== s.vid)].slice(0, 6));
            beep(4, 990);
            note(`SOS from ${s.vid} at ${s.km} · nearest ${s.hospital.name}`);
          }
        });
      } catch (e) {
        setStatus(`error: ${(e as Error).message}`);
      }
    })();

    return () => { cancelled = true; clearInterval(timer); simRef.current?.stop(); conn?.close(); map?.remove(); };
  }, []);

  const live = status === 'live';

  function toggleTraffic() {
    if (!connRef.current) return;
    if (simRef.current?.running) {
      simRef.current.stop();
      setSimOn(false);
      noteRef.current('simulated traffic stopped');
      return;
    }
    const c = connRef.current;
    simRef.current = new TrafficSim((t, p) => c.publish(t, p), (s) => noteRef.current(s));
    simRef.current.start();
    setSimOn(true);
    mapRef.current?.flyTo({ center: [77.858, 27.376], zoom: 12.8, pitch: 50, duration: 2500 });
    noteRef.current('simulated traffic started · 12 vehicles');
  }

  return (
    <main onClick={unlockAudio} style={{ height: '100dvh', display: 'flex', flexDirection: 'column' }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '12px 18px', borderBottom: '1px solid var(--line)' }}>
        <Link href="/" style={{ fontWeight: 600, fontSize: 17 }}>Kohra <span className="serif" style={{ color: 'var(--peach)' }}>Kavach</span> <span style={{ color: 'var(--dim)', fontWeight: 400 }}>Control room</span></Link>
        <span className="pill">{YAMUNA.name}</span>
        <div style={{ flex: 1 }} />
        <span className="pill"><b style={{ color: 'var(--fg)' }}>{count}</b> vehicles live</span>
        <span className="pill" style={{ color: 'var(--hazard)' }}><b>{hazards.length}</b> hazards</span>
        <span className="pill" style={{ color: 'var(--clear)' }}><b>{warnings}</b> warnings sent</span>
        <span className="pill" style={{ color: 'var(--peach)' }}>fog <b>{fog ? `${fog.visibilityM} m` : '40 m'}</b>{fog ? ` · ${fog.km}` : ' · default'}</span>
        <span className="mono" style={{ fontSize: 12, color: live ? 'var(--clear)' : 'var(--caution)', display: 'flex', gap: 6, alignItems: 'center' }}><span className={`dot ${live ? 'pulse' : ''}`} style={{ background: live ? 'var(--clear)' : 'var(--caution)' }} />{live ? 'LIVE' : status.toUpperCase()}</span>
      </header>
      <div style={{ flex: 1, display: 'flex', flexWrap: 'wrap', minHeight: 0 }}>
        <div ref={mapDiv} style={{ flex: '999 1 600px', minHeight: 420 }} aria-label="Live map of the Yamuna Expressway" />
        <aside style={{ flex: '1 1 320px', maxWidth: '100%', padding: 16, borderLeft: '1px solid var(--line)', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className={`btn ${simOn ? '' : 'btn-primary'}`} disabled={!live} onClick={toggleTraffic} style={{ minHeight: 42, flex: 1 }}>{simOn ? 'Stop traffic' : 'Start traffic'}</button>
            <button className="btn btn-danger" disabled={!simOn} onClick={() => { unlockAudio(); simRef.current?.incident(); }} style={{ minHeight: 42, flex: 1, opacity: simOn ? 1 : 0.4 }}>Trigger incident</button>
          </section>
          {sos.length > 0 && (
            <section>
              <h2 style={{ margin: 0, fontSize: 16, color: 'var(--hazard)' }}>SOS</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
                {sos.map((s) => (
                  <div key={s.vid + s.ts} className="card flash" style={{ padding: '12px 14px', borderColor: 'var(--hazard)' }}>
                    <p className="mono" style={{ margin: 0, fontSize: 11, color: 'var(--hazard)' }}>CRASH · NO RESPONSE · {s.km} · {s.type.toUpperCase()}</p>
                    <p style={{ margin: '4px 0 0', fontSize: 15, fontWeight: 600 }}>Nearest: {s.hospital.name}, {s.hospital.city}</p>
                    <p className="mono" style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--dim)' }}>about {s.hospital.distanceKm} km away · {new Date(s.ts).toLocaleTimeString()}</p>
                  </div>
                ))}
              </div>
            </section>
          )}
          <section>
            <h2 style={{ margin: 0, fontSize: 16 }}>Active hazards</h2>
            {hazards.length === 0 && <p style={{ color: 'var(--dim)', fontSize: 14 }}>None. Press Start traffic, then Trigger incident, or hit Hard brake on a phone.</p>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
              {hazards.slice(0, 8).map((h) => (
                <div key={h.hazard.id} className="card" style={{ padding: '12px 14px', borderColor: 'rgba(255,74,61,.4)' }}>
                  <p className="mono" style={{ margin: 0, fontSize: 11, color: 'var(--hazard)' }}>{h.hazard.kind.toUpperCase()} · {h.hazard.km} · {(h.hazard.vehicleType ?? 'vehicle').toUpperCase()}</p>
                  <p style={{ margin: '4px 0 0', fontSize: 15, fontWeight: 600 }}>{h.warned} warned · {h.critical} told to brake now</p>
                  <p className="mono" style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--dim)' }}>brake → warning in {h.latencyMs} ms</p>
                </div>
              ))}
            </div>
          </section>
          <section>
            <h2 style={{ margin: 0, fontSize: 16 }}>Live log</h2>
            <pre className="mono" style={{ margin: '10px 0 0', fontSize: 11, color: 'var(--mute)', whiteSpace: 'pre-wrap' }}>{log.join('\n') || '…'}</pre>
          </section>
        </aside>
      </div>
    </main>
  );
}

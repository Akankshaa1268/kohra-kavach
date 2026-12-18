/**
 * Kohra Kavach LOCAL MODE.
 * One small Node server that stands in for the AWS side while there is no AWS account:
 *   - an MQTT-over-WebSocket broker (what AWS IoT Core does), on ws://<this computer>:8787/mqtt
 *   - the ingest + hazard engine (what the two Lambdas do), using the same @kk/core logic
 *   - GET /state and /health (what the HTTP API does)
 * The web app switches to this when public/config.json says "mode": "local".
 * Run: npm run local
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { WebSocketServer } from 'ws';
import mqttPacket from 'mqtt-packet';
import { ROADS, YAMUNA, CORRIDOR_BY_ID, snapToRoad, pointAtChainage, directionOf, findAffected, buildAlert, kmLabel } from '../packages/core/src/index.ts';

const PORT = Number(process.env.PORT ?? 8787);
const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../apps/web/out');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain', '.mp3': 'audio/mpeg', '.webmanifest': 'application/manifest+json' };

/** Serves the built website (apps/web/out) so the page, the relay and /state share one address. */
function serveSite(urlPath, res) {
  let rel = decodeURIComponent(urlPath);
  if (rel.endsWith('/')) rel += 'index.html';
  let file = path.join(SITE, rel);
  if (!file.startsWith(SITE)) { res.statusCode = 403; return res.end(); }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file) && fs.existsSync(file + '.html')) file += '.html';
  if (!fs.existsSync(file)) {
    res.statusCode = fs.existsSync(SITE) ? 404 : 503;
    res.setHeader('content-type', 'text/plain');
    return res.end(fs.existsSync(SITE) ? 'Not found' : 'Website not built yet: run npm run build:web');
  }
  res.setHeader('content-type', MIME[path.extname(file)] ?? 'application/octet-stream');
  if (rel.endsWith('config.json')) res.setHeader('cache-control', 'no-store');
  fs.createReadStream(file).pipe(res);
}
const VISIBILITY_M = Number(process.env.VISIBILITY_M ?? 40);
const SEARCH_M = 1300;
const MAX_OFFSET_M = 3000;

const vehicles = new Map(); // vid -> VehicleState
const fogReadings = new Map(); // road id -> latest { visibilityM, ts } from a driver's fog photo
const hazards = [];         // recent hazard summaries
const clients = new Set();  // { ws, id, subs: string[] }

const t = () => new Date().toLocaleTimeString('en-IN', { hour12: false });
const log = (...a) => console.log(`[${t()}]`, ...a);

// ---------- broker ----------
function matches(filter, topic) {
  const f = filter.split('/');
  const p = topic.split('/');
  for (let i = 0; i < f.length; i++) {
    if (f[i] === '#') return true;
    if (i >= p.length) return false;
    if (f[i] !== '+' && f[i] !== p[i]) return false;
  }
  return f.length === p.length;
}

function send(c, packet) {
  if (c.ws.readyState === 1) c.ws.send(mqttPacket.generate(packet));
}

function fanout(topic, payload) {
  for (const c of clients) {
    if (c.subs.some((s) => matches(s, topic))) {
      send(c, { cmd: 'publish', topic, payload, qos: 0, retain: false, dup: false });
    }
  }
}

function publishJson(topic, obj) {
  fanout(topic, Buffer.from(JSON.stringify(obj)));
}

// ---------- "Lambdas" ----------
function ingest(msg) {
  if (!msg?.vid || typeof msg.lat !== 'number' || typeof msg.lon !== 'number') return;
  const road = ROADS[msg.road ?? 'yamuna'] ?? YAMUNA;
  const snap = snapToRoad(road, msg.lat, msg.lon);
  if (snap.offsetM > MAX_OFFSET_M) return;
  const dir = directionOf(snap.bearing, msg.heading);
  if (!vehicles.has(msg.vid)) log(`+ ${msg.type ?? 'car'} ${msg.vid} joined at ${kmLabel(snap.chainageM)}`);
  vehicles.set(msg.vid, {
    vid: msg.vid,
    type: msg.type ?? 'car',
    road: road.id,
    dir,
    roadDir: `${road.id}#${dir}`,
    chainageM: Math.round(snap.chainageM),
    speedKmh: Math.round(msg.speedKmh ?? 0),
    lat: msg.lat,
    lon: msg.lon,
    ts: msg.ts ?? Date.now(),
    sim: !!msg.sim
  });
}

function hazard(ev) {
  const started = Date.now();
  if (!ev?.vid || !ev.kind || ev.kind === 'sos_cancel') return;
  const road = ROADS[ev.road ?? 'yamuna'] ?? YAMUNA;
  const snap = snapToRoad(road, ev.lat, ev.lon);
  const dir = vehicles.get(ev.vid)?.dir ?? directionOf(snap.bearing, ev.heading);
  const h = {
    id: `${ev.vid}-${ev.ts ?? started}`,
    road: road.id,
    dir,
    chainageM: Math.round(snap.chainageM),
    kind: ev.kind === 'crash' ? 'crash' : ev.kind === 'stop' ? 'stop' : 'brake',
    sourceVid: ev.vid,
    ts: ev.ts ?? started
  };
  const lo = dir === 1 ? h.chainageM - SEARCH_M : h.chainageM;
  const hi = dir === 1 ? h.chainageM : h.chainageM + SEARCH_M;
  const nearby = [...vehicles.values()].filter((v) => v.roadDir === `${road.id}#${dir}` && v.chainageM >= lo && v.chainageM <= hi);
  const affected = findAffected(h, nearby, started);
  const fr = fogReadings.get(road.id);
  const vis = fr && started - fr.ts < 10 * 60000 ? fr.visibilityM : VISIBILITY_M;
  const alerts = affected.map((a) => buildAlert(h, a, vis, started));
  for (const al of alerts) publishJson(`kk/alerts/${al.vid}`, al);

  const summary = {
    type: 'hazard',
    hazard: { ...h, km: kmLabel(h.chainageM), lat: ev.lat, lon: ev.lon, vehicleType: ev.type },
    warned: alerts.length,
    critical: alerts.filter((a) => a.severity === 'CRITICAL').length,
    latencyMs: Math.max(0, Date.now() - (ev.ts ?? started))
  };
  publishJson(`kk/hazards/${road.id}`, summary);
  hazards.push({ ...summary.hazard, warned: summary.warned, active: 1 });
  while (hazards.length > 50) hazards.shift();
  log(`! ${h.kind.toUpperCase()} by ${ev.vid} at ${summary.hazard.km} -> warned ${alerts.length} vehicle(s)` +
      (alerts.length ? ` [${alerts.map((a) => `${a.vid} ${a.severity} ${a.distanceM}m`).join(', ')}]` : '') +
      ` in ${summary.latencyMs} ms`);
}

function onPublish(topic, payload) {
  fanout(topic, payload);
  let msg;
  try { msg = JSON.parse(payload.toString()); } catch { return; }
  if (topic.startsWith('kk/telemetry/')) ingest(msg);
  else if (topic.startsWith('kk/events/')) hazard(msg);
  else if (topic.startsWith('kk/fog/') && typeof msg.visibilityM === 'number') {
    fogReadings.set(topic.split('/')[2] || 'yamuna', { visibilityM: msg.visibilityM, ts: msg.ts ?? Date.now() });
    log(`~ fog reading ${msg.visibilityM} m (${msg.level}, ${msg.source}) at ${msg.km}`);
  }
}

// ---------- live traffic from TomTom (free key, kept on this laptop only) ----------
const KEY_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'tomtom-key.txt');
function tomtomKey() {
  if (process.env.TOMTOM_KEY) return process.env.TOMTOM_KEY.trim();
  try { return fs.readFileSync(KEY_FILE, 'utf8').trim(); } catch { return ''; }
}
const ICON = { 1: 'Accident', 2: 'Fog', 3: 'Danger', 4: 'Rain', 5: 'Ice', 6: 'Jam', 7: 'Lane closed', 8: 'Road closed', 9: 'Road works', 10: 'Wind', 11: 'Flooding', 14: 'Broken down vehicle' };
const trafficCache = new Map();
async function traffic(roadId) {
  const c = CORRIDOR_BY_ID[roadId];
  const empty = { key: false, ok: false, points: [], incidents: [], ts: Date.now() };
  if (!c) return { ...empty, error: 'unknown road' };
  const key = tomtomKey();
  if (!key) return empty;
  const hit = trafficCache.get(roadId);
  if (hit && Date.now() - hit.ts < (hit.ok ? 10 * 60000 : 60000)) return hit;
  let out;
  try {
    const spots = c.towns.map((t) => {
      const s = snapToRoad(c.road, t.lat, t.lon);
      const p = pointAtChainage(c.road, s.chainageM);
      return { name: t.name, lat: p.lat, lon: p.lon };
    });
    const points = await Promise.all(spots.map(async (t) => {
      const r = await fetch(`https://api.tomtom.com/traffic/services/4/flowSegmentData/absolute/10/json?key=${key}&point=${t.lat},${t.lon}&unit=KMPH`);
      if (!r.ok) throw new Error(`TomTom flow ${r.status}`);
      const f = (await r.json()).flowSegmentData ?? {};
      return { name: t.name, currentKmh: f.currentSpeed ?? 0, freeKmh: f.freeFlowSpeed ?? 0, closed: !!f.roadClosure, confidence: f.confidence ?? 0 };
    }));
    const fields = '{incidents{type,geometry{type,coordinates},properties{id,iconCategory,magnitudeOfDelay,events{description},from,to,delay}}}';
    const seen = new Map();
    await Promise.all(spots.map(async (t) => {
      const bbox = [t.lon - 0.12, t.lat - 0.12, t.lon + 0.12, t.lat + 0.12].map((n) => n.toFixed(4)).join(',');
      const r = await fetch(`https://api.tomtom.com/traffic/services/5/incidentDetails?key=${key}&bbox=${bbox}&fields=${encodeURIComponent(fields)}&language=en-GB&timeValidityFilter=present`);
      if (!r.ok) return;
      for (const i of (await r.json()).incidents ?? []) {
        const g = i.geometry ?? {};
        const first = g.type === 'Point' ? g.coordinates : g.coordinates?.[0];
        if (!first) continue;
        const s = snapToRoad(c.road, first[1], first[0]);
        if (s.offsetM > 1500) continue; // on some other road
        const pr = i.properties ?? {};
        const id = pr.id ?? `${first[0]},${first[1]}`;
        if (seen.has(id)) continue;
        const desc = pr.events?.[0]?.description ?? '';
        seen.set(id, { kind: ICON[pr.iconCategory] ?? 'Incident', text: [desc, pr.from && pr.to ? `${pr.from} to ${pr.to}` : ''].filter(Boolean).join(' · '), lat: first[1], lon: first[0], km: kmLabel(s.chainageM), chainageM: Math.round(s.chainageM), delayS: pr.delay ?? 0 });
      }
    }));
    out = { key: true, ok: true, points, incidents: [...seen.values()].sort((a, b) => a.chainageM - b.chainageM), ts: Date.now() };
    log(`~ traffic ${c.short}: ${points.map((p) => `${p.name} ${p.currentKmh}/${p.freeKmh}`).join(', ')}, ${out.incidents.length} incident(s)`);
  } catch (e) {
    out = { key: true, ok: false, error: String(e?.message ?? e), points: [], incidents: [], ts: Date.now() };
    log(`~ traffic ${roadId} failed: ${out.error}`);
  }
  trafficCache.set(roadId, out);
  return out;
}

// ---------- HTTP (/state, /health) + WebSocket upgrade ----------
const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const urlPath = (req.url ?? '/').split('?')[0];
  if (urlPath === '/traffic') {
    res.setHeader('content-type', 'application/json');
    const road = new URL(req.url ?? '/', 'http://x').searchParams.get('road') ?? 'yamuna';
    traffic(road).then((t) => res.end(JSON.stringify(t)), (e) => res.end(JSON.stringify({ key: false, ok: false, error: String(e), points: [], incidents: [] })));
    return;
  }
  if (urlPath !== '/health' && urlPath !== '/state') return serveSite(urlPath, res);
  res.setHeader('content-type', 'application/json');
  if (urlPath.endsWith('/health')) return res.end(JSON.stringify({ ok: true, mode: 'local', ts: Date.now() }));
  if (urlPath.endsWith('/state')) {
    const now = Date.now();
    return res.end(JSON.stringify({
      vehicles: [...vehicles.values()].filter((v) => now - v.ts < 30000),
      hazards: hazards.filter((h) => now - h.ts < 3 * 60000),
      ts: now
    }));
  }
});

const wss = new WebSocketServer({ server });
wss.on('connection', (ws) => {
  const c = { ws, id: '?', subs: [] };
  clients.add(c);
  const parser = mqttPacket.parser({ protocolVersion: 4 });
  parser.on('packet', (p) => {
    switch (p.cmd) {
      case 'connect':
        c.id = p.clientId;
        send(c, { cmd: 'connack', returnCode: 0, sessionPresent: false });
        break;
      case 'subscribe':
        for (const s of p.subscriptions) if (!c.subs.includes(s.topic)) c.subs.push(s.topic);
        send(c, { cmd: 'suback', messageId: p.messageId, granted: p.subscriptions.map(() => 0) });
        break;
      case 'unsubscribe':
        c.subs = c.subs.filter((s) => !p.unsubscriptions.includes(s));
        send(c, { cmd: 'unsuback', messageId: p.messageId });
        break;
      case 'publish':
        if (p.qos === 1) send(c, { cmd: 'puback', messageId: p.messageId });
        onPublish(p.topic, Buffer.isBuffer(p.payload) ? p.payload : Buffer.from(p.payload ?? ''));
        break;
      case 'pingreq':
        send(c, { cmd: 'pingresp' });
        break;
      case 'disconnect':
        ws.close();
        break;
    }
  });
  parser.on('error', () => ws.close());
  ws.on('message', (data) => parser.parse(Buffer.isBuffer(data) ? data : Buffer.from(data)));
  ws.on('close', () => clients.delete(c));
  ws.on('error', () => clients.delete(c));
});

// Forget vehicles that stopped sending.
setInterval(() => {
  const now = Date.now();
  for (const [vid, v] of vehicles) if (now - v.ts > 120000) vehicles.delete(vid);
}, 10000);

server.listen(PORT, '0.0.0.0', () => {
  const ips = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
  console.log('');
  console.log('  KOHRA KAVACH - local mode (stands in for AWS IoT Core + Lambdas)');
  console.log(`  Control room:  http://localhost:${PORT}/control/`);
  console.log(`  Driver:        http://localhost:${PORT}/drive/`);
  for (const ip of ips) console.log(`  Phones on the same Wi-Fi: http://${ip}:${PORT}/drive/`);
  console.log('  Keep this window open.\n');
});

/**
 * Road geometry and snapping. A road is a polyline; "chainage" is metres along it from the start.
 * YAMUNA is an approximate centreline of the Yamuna Expressway (Greater Noida → Agra), good to
 * a few hundred metres. Swap in an OpenStreetMap export later for exact geometry.
 */
export type LatLon = [number, number];

export interface Road {
  id: string;
  name: string;
  pts: { lat: number; lon: number; cum: number }[];
  lengthM: number;
}

const R = 6371000;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export function haversineM(a: LatLon, b: LatLon): number {
  const dLat = rad(b[0] - a[0]);
  const dLon = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearingDeg(a: LatLon, b: LatLon): number {
  const y = Math.sin(rad(b[1] - a[1])) * Math.cos(rad(b[0]));
  const x = Math.cos(rad(a[0])) * Math.sin(rad(b[0])) - Math.sin(rad(a[0])) * Math.cos(rad(b[0])) * Math.cos(rad(b[1] - a[1]));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

export function buildRoad(id: string, name: string, coords: LatLon[]): Road {
  let cum = 0;
  const pts = coords.map((c, i) => {
    if (i > 0) cum += haversineM(coords[i - 1], c);
    return { lat: c[0], lon: c[1], cum };
  });
  return { id, name, pts, lengthM: cum };
}

export interface Snap {
  chainageM: number;
  offsetM: number;
  bearing: number;
}

/** Nearest point on the road to (lat, lon): chainage along it, sideways offset and road bearing there. */
export function snapToRoad(road: Road, lat: number, lon: number): Snap {
  let best: Snap = { chainageM: 0, offsetM: Infinity, bearing: 0 };
  const kx = Math.cos(rad(lat)) * R * (Math.PI / 180);
  const ky = R * (Math.PI / 180);
  for (let i = 1; i < road.pts.length; i++) {
    const a = road.pts[i - 1];
    const b = road.pts[i];
    const ax = (a.lon - lon) * kx, ay = (a.lat - lat) * ky;
    const bx = (b.lon - lon) * kx, by = (b.lat - lat) * ky;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    const px = ax + t * dx, py = ay + t * dy;
    const off = Math.hypot(px, py);
    if (off < best.offsetM) {
      best = { chainageM: a.cum + t * (b.cum - a.cum), offsetM: off, bearing: bearingDeg([a.lat, a.lon], [b.lat, b.lon]) };
    }
  }
  return best;
}

/** Point (and road bearing) at a chainage. Used by Demo drive and the simulator. */
export function pointAtChainage(road: Road, chainageM: number): { lat: number; lon: number; bearing: number } {
  const c = Math.max(0, Math.min(road.lengthM, chainageM));
  for (let i = 1; i < road.pts.length; i++) {
    const a = road.pts[i - 1];
    const b = road.pts[i];
    if (c <= b.cum || i === road.pts.length - 1) {
      const t = (c - a.cum) / (b.cum - a.cum || 1);
      return { lat: a.lat + t * (b.lat - a.lat), lon: a.lon + t * (b.lon - a.lon), bearing: bearingDeg([a.lat, a.lon], [b.lat, b.lon]) };
    }
  }
  const last = road.pts[road.pts.length - 1];
  return { lat: last.lat, lon: last.lon, bearing: 0 };
}

/** +1 when heading roughly along the road's direction of chainage, -1 when against it. */
export function directionOf(roadBearing: number, heading?: number | null): 1 | -1 {
  if (heading == null || Number.isNaN(heading)) return 1;
  const diff = Math.abs(((heading - roadBearing + 540) % 360) - 180);
  return diff <= 90 ? 1 : -1;
}

export const YAMUNA: Road = buildRoad('yamuna', 'Yamuna Expressway', [
  [28.451, 77.532],
  [28.36, 77.565],
  [28.257, 77.586],
  [28.153, 77.605],
  [28.06, 77.622],
  [27.97, 77.64],
  [27.855, 77.672],
  [27.74, 77.705],
  [27.62, 77.735],
  [27.48, 77.78],
  [27.39, 77.84],
  [27.31, 77.93],
  [27.24, 78.02],
  [27.2, 78.09]
]);

export const ROADS: Record<string, Road> = { yamuna: YAMUNA };

/** Kilometre marker shown to people ("km 126.8"). */
export const kmLabel = (chainageM: number) => `km ${(chainageM / 1000).toFixed(1)}`;

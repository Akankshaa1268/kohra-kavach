import { profileOf } from './profiles.ts';
import { safeSpeedKmh, stoppingDistanceM } from './physics.ts';
import type { Alert, Severity, VehicleType } from './types.ts';

/** Where every vehicle is right now, as stored by the ingest Lambda. */
export interface VehicleState {
  vid: string;
  type: VehicleType;
  road: string;
  dir: 1 | -1;
  chainageM: number;
  speedKmh: number;
  ts: number;
}

export interface HazardPoint {
  id: string;
  road: string;
  dir: 1 | -1;
  chainageM: number;
  kind: 'brake' | 'stop' | 'crash';
  sourceVid: string;
  ts: number;
}

export interface Affected {
  vehicle: VehicleState;
  gapM: number;
  severity: Severity;
  action: Alert['action'];
}

const STALE_MS = 15000;

/**
 * Vehicles that must be warned about a hazard: same road, same direction, behind it,
 * and inside their own warning range (trucks 1.2 km, buses 1 km, cars and bikes 500 m).
 * Closest first.
 */
export function findAffected(h: HazardPoint, vehicles: VehicleState[], now = Date.now()): Affected[] {
  const out: Affected[] = [];
  for (const v of vehicles) {
    if (v.vid === h.sourceVid || v.road !== h.road || v.dir !== h.dir) continue;
    if (now - v.ts > STALE_MS) continue;
    const gapM = (h.chainageM - v.chainageM) * h.dir;
    if (gapM <= 0 || gapM > profileOf(v.type).warnRangeM) continue;
    const stop = stoppingDistanceM(v.speedKmh, v.type);
    const critical = h.kind === 'crash' || gapM <= Math.max(400, stop * 1.6);
    out.push({ vehicle: v, gapM, severity: critical ? 'CRITICAL' : 'WARNING', action: critical ? 'BRAKE_NOW' : 'SLOW_DOWN' });
  }
  return out.sort((a, b) => a.gapM - b.gapM);
}

const round10 = (m: number) => Math.max(10, Math.round(m / 10) * 10);

export function buildAlert(h: HazardPoint, a: Affected, visibilityM = 40, now = Date.now()): Alert {
  const d = round10(a.gapM);
  const safe = safeSpeedKmh(visibilityM, a.vehicle.type);
  const crash = h.kind === 'crash';
  const messageEn = a.action === 'BRAKE_NOW'
    ? `${crash ? 'Crash' : 'Stopped vehicle'} ${d} metres ahead. Brake now.`
    : `Traffic braking ${d} metres ahead. Slow down to ${safe}.`;
  const messageHi = a.action === 'BRAKE_NOW'
    ? `आगे ${d} मीटर पर ${crash ? 'दुर्घटना हुई' : 'गाड़ी रुकी'} है। ब्रेक लगाइए।`
    : `आगे ${d} मीटर पर ट्रैफ़िक धीमा है। ${safe} से नीचे चलिए।`;
  return {
    hazardId: h.id,
    vid: a.vehicle.vid,
    severity: a.severity,
    action: a.action,
    distanceM: d,
    safeSpeedKmh: safe,
    messageEn,
    messageHi,
    audioKey: a.action === 'BRAKE_NOW' ? 'brake_now' : 'slow_down',
    ts: now
  };
}

'use client';
import { PROFILES, pointAtChainage, type Alert, type Corridor, type VehicleType } from '@kk/core';

/**
 * Simulated traffic for the demo. Each vehicle sends telemetry exactly like a phone,
 * reacts to its own warnings (slows or stops), and a vehicle that has to stop reports
 * a stop itself, so warnings ripple back down the queue the way a real pileup would.
 * It runs on whichever expressway the control room has open.
 */
interface SimVehicle {
  vid: string;
  type: VehicleType;
  ch: number;
  dir: 1 | -1;
  speed: number;
  cruise: number;
  target: number;
  reactAt: number;
  stoppedSince: number;
  reported: boolean;
  resumeAt: number;
}

type Publish = (topic: string, payload: unknown) => void;

/** km relative to the corridor's demo point. */
const LAYOUT: { type: VehicleType; km: number; dir: 1 | -1; cruise: number }[] = [
  { type: 'car', km: 0.6, dir: 1, cruise: 60 },
  { type: 'truck', km: 0.38, dir: 1, cruise: 50 },
  { type: 'car', km: 0.2, dir: 1, cruise: 60 },
  { type: 'bus', km: -0.02, dir: 1, cruise: 55 },
  { type: 'bike', km: -0.2, dir: 1, cruise: 45 },
  { type: 'car', km: -0.4, dir: 1, cruise: 60 },
  { type: 'truck', km: -0.65, dir: 1, cruise: 45 },
  { type: 'car', km: -0.85, dir: 1, cruise: 55 },
  { type: 'car', km: 3.8, dir: -1, cruise: 70 },
  { type: 'truck', km: 4.3, dir: -1, cruise: 50 },
  { type: 'bus', km: 4.9, dir: -1, cruise: 55 },
  { type: 'car', km: 5.4, dir: -1, cruise: 65 }
];

export class TrafficSim {
  vehicles: SimVehicle[] = [];
  private timer: ReturnType<typeof setInterval> | undefined;
  private ticks = 0;

  constructor(private corridor: Corridor, private publish: Publish, private onLog: (s: string) => void = () => {}) {}

  get running() { return !!this.timer; }
  get roadId() { return this.corridor.id; }

  start() {
    if (this.timer) return;
    const tag = Math.random().toString(36).slice(2, 5);
    const base = this.corridor.demoKm;
    this.ticks = 0;
    this.vehicles = LAYOUT.map((l, i) => ({
      vid: `sim-${l.type}-${tag}${String(i + 1).padStart(2, '0')}`,
      type: l.type,
      ch: (base + l.km) * 1000,
      dir: l.dir,
      speed: l.cruise,
      cruise: l.cruise,
      target: l.cruise,
      reactAt: 0,
      stoppedSince: 0,
      reported: false,
      resumeAt: 0
    }));
    this.timer = setInterval(() => this.tick(0.25), 250);
  }

  stop() {
    clearInterval(this.timer);
    this.timer = undefined;
    this.vehicles = [];
  }

  /** A warning arrived for one of our vehicles: react after a short delay, like a driver would. */
  onAlert(a: Alert) {
    const v = this.vehicles.find((x) => x.vid === a.vid);
    if (!v) return false;
    if (v.speed === 0) return true; // already stopped and already reported
    const target = a.severity === 'CRITICAL' ? 0 : Math.min(v.speed, a.safeSpeedKmh);
    if (target < v.target || v.target === v.cruise) {
      v.target = target;
      v.reactAt = Date.now() + 700;
      v.reported = false;
      v.resumeAt = Date.now() + 15000;
    }
    return true;
  }

  /** Make the vehicle with the most traffic behind it stop suddenly. */
  incident(): string | null {
    const moving = this.vehicles.filter((v) => v.speed > 20);
    if (!moving.length) return null;
    const behind = (v: SimVehicle) => this.vehicles.filter((o) => o !== v && o.dir === v.dir && (v.ch - o.ch) * v.dir > 0 && (v.ch - o.ch) * v.dir < 1300).length;
    const v = moving.sort((a, b) => behind(b) - behind(a))[0];
    v.speed = 0;
    v.target = 0;
    v.stoppedSince = Date.now();
    v.reported = true;
    this.event(v, 'brake');
    this.onLog(`incident: ${v.type} ${v.vid} stopped suddenly`);
    return v.vid;
  }

  private event(v: SimVehicle, kind: 'brake' | 'stop') {
    const p = pointAtChainage(this.corridor.road, v.ch);
    const heading = v.dir === 1 ? p.bearing : (p.bearing + 180) % 360;
    this.publish(`kk/events/${v.vid}`, { vid: v.vid, type: v.type, kind, lat: p.lat, lon: p.lon, speedKmh: Math.round(v.speed), heading, road: this.corridor.id, ts: Date.now(), sim: true });
  }

  private tick(dt: number) {
    const now = Date.now();
    const lo = (this.corridor.demoKm - 15) * 1000, hi = (this.corridor.demoKm + 25) * 1000;
    this.ticks++;
    for (const v of this.vehicles) {
      const prof = PROFILES[v.type];
      if (now >= v.reactAt && v.speed !== v.target) {
        const step = (v.speed > v.target ? prof.decelMs2 : 1.2) * 3.6 * dt;
        v.speed = v.speed > v.target ? Math.max(v.target, v.speed - step) : Math.min(v.target, v.speed + step);
      }
      // A slowed (not stopped) vehicle speeds back up once the warning has passed.
      if (v.target > 0 && v.target < v.cruise && now > v.resumeAt) v.target = v.cruise;
      v.ch += v.dir * (v.speed / 3.6) * dt;
      if (v.ch > hi) v.ch = lo + 5000;
      if (v.ch < lo) v.ch = hi - 5000;

      if (v.speed === 0) {
        v.stoppedSince ||= now;
        // A vehicle that had to stop becomes a hazard for the traffic behind it.
        if (!v.reported) { v.reported = true; this.event(v, 'stop'); }
        // Clear the road after 20 seconds and drive on.
        if (now - v.stoppedSince > 20000) { v.target = v.cruise; v.stoppedSince = 0; }
      } else if (v.speed > 5) {
        v.stoppedSince = 0;
      }
    }
    if (this.ticks % 4 === 0) {
      for (const v of this.vehicles) {
        const p = pointAtChainage(this.corridor.road, v.ch);
        const heading = v.dir === 1 ? p.bearing : (p.bearing + 180) % 360;
        this.publish(`kk/telemetry/${v.vid}`, { vid: v.vid, type: v.type, lat: p.lat, lon: p.lon, speedKmh: Math.round(v.speed), heading, road: this.corridor.id, ts: now, sim: true });
      }
    }
  }
}

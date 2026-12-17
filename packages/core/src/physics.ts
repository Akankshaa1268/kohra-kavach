import { profileOf } from './profiles.ts';
import type { VehicleType } from './types.ts';

export const kmhToMs = (kmh: number) => kmh / 3.6;
export const msToKmh = (ms: number) => ms * 3.6;

/** Metres needed to stop from speedKmh: reaction distance + braking distance. */
export function stoppingDistanceM(speedKmh: number, type: VehicleType): number {
  const p = profileOf(type);
  const v = kmhToMs(Math.max(0, speedKmh));
  return v * p.reactionS + (v * v) / (2 * p.decelMs2);
}

/**
 * Highest speed at which this vehicle can stop within a safe share of what the driver can see.
 * Uses 60% of visibility because drivers over-estimate how far they can see in fog.
 */
export function safeSpeedKmh(visibilityM: number, type: VehicleType, margin = 0.6): number {
  const p = profileOf(type);
  const d = Math.max(1, visibilityM * margin);
  const t = p.reactionS;
  const a = p.decelMs2;
  // Solve v*t + v²/(2a) = d for v.
  const v = a * (-t + Math.sqrt(t * t + (2 * d) / a));
  const kmh = msToKmh(v);
  return Math.max(10, Math.min(100, Math.round(kmh / 5) * 5));
}

/** Seconds until reaching a point gapM ahead at speedKmh (Infinity when stopped). */
export function timeToReachS(gapM: number, speedKmh: number): number {
  const v = kmhToMs(speedKmh);
  return v <= 0.1 ? Infinity : gapM / v;
}

/** Hard brake: deceleration ≥ 3.5 m/s² sustained, or a GPS speed drop of 12+ km/h within 2 s. */
export function isHardBrake(decelMs2: number, speedDropKmhIn2s = 0): boolean {
  return decelMs2 >= 3.5 || speedDropKmhIn2s >= 12;
}

/** Crash: a spike of 4 g or more. */
export function isCrashSpike(accelMs2: number): boolean {
  return accelMs2 >= 4 * 9.81;
}

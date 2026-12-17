export type VehicleType = 'bike' | 'car' | 'bus' | 'truck';
export type Severity = 'CRITICAL' | 'WARNING' | 'INFO';
export type EventKind = 'brake' | 'stop' | 'crash' | 'sos_cancel';

/** Sent by every phone (or simulated vehicle) about once a second on kk/telemetry/{vid}. */
export interface Telemetry {
  vid: string;
  type: VehicleType;
  lat: number;
  lon: number;
  speedKmh: number;
  heading?: number;
  accel?: number;
  ts: number;
  sim?: boolean;
}

/** Sent on kk/events/{vid} when a phone detects a hard brake, a stop or a crash. */
export interface VehicleEvent {
  vid: string;
  type: VehicleType;
  kind: EventKind;
  lat: number;
  lon: number;
  speedKmh: number;
  ts: number;
  sim?: boolean;
}

/** A vehicle's position once snapped to the road. dir +1 = towards Agra (km increasing). */
export interface RoadPosition {
  road: string;
  chainageM: number;
  dir: 1 | -1;
  offsetM: number;
}

/** Sent to one phone on kk/alerts/{vid}. */
export interface Alert {
  hazardId: string;
  vid: string;
  severity: Severity;
  action: 'BRAKE_NOW' | 'SLOW_DOWN' | 'FOG_AHEAD';
  distanceM: number;
  safeSpeedKmh: number;
  messageEn: string;
  messageHi: string;
  audioKey: string;
  ts: number;
}

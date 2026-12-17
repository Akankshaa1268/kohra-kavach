import type { VehicleType } from './types.ts';

export interface VehicleProfile {
  type: VehicleType;
  label: string;
  /** Driver reaction time in fog, seconds. */
  reactionS: number;
  /** Braking deceleration on a damp, foggy road, m/s². */
  decelMs2: number;
  /** How far behind a hazard this vehicle is warned, metres. */
  warnRangeM: number;
}

export const PROFILES: Record<VehicleType, VehicleProfile> = {
  bike: { type: 'bike', label: 'Bike', reactionS: 1.8, decelMs2: 4.0, warnRangeM: 500 },
  car: { type: 'car', label: 'Car', reactionS: 1.8, decelMs2: 4.5, warnRangeM: 500 },
  bus: { type: 'bus', label: 'Bus', reactionS: 2.0, decelMs2: 3.0, warnRangeM: 1000 },
  truck: { type: 'truck', label: 'Truck', reactionS: 2.0, decelMs2: 2.6, warnRangeM: 1200 }
};

export function profileOf(type: VehicleType): VehicleProfile {
  return PROFILES[type] ?? PROFILES.car;
}

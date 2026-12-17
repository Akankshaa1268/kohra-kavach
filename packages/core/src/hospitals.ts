import { haversineM } from './road.ts';

export interface Hospital { name: string; city: string; lat: number; lon: number }

/**
 * Hospitals along the Yamuna Expressway corridor, used to point an SOS at the nearest one.
 * Locations are approximate. On AWS this list is replaced by an Amazon Location place search.
 */
export const HOSPITALS: Hospital[] = [
  { name: 'Sharda Hospital', city: 'Greater Noida', lat: 28.4734, lon: 77.483 },
  { name: 'Community Health Centre Jewar', city: 'Jewar', lat: 28.122, lon: 77.556 },
  { name: 'Nayati Medicity', city: 'Mathura', lat: 27.556, lon: 77.664 },
  { name: 'S.N. Medical College Hospital', city: 'Agra', lat: 27.1855, lon: 78.012 }
];

/** India's emergency numbers: 112 (all emergencies) and 1033 (NHAI highway helpline). */
export const EMERGENCY = { all: '112', highway: '1033' };

export function nearestHospital(lat: number, lon: number): { hospital: Hospital; distanceKm: number } {
  let best = HOSPITALS[0];
  let bestM = Infinity;
  for (const h of HOSPITALS) {
    const d = haversineM([lat, lon], [h.lat, h.lon]);
    if (d < bestM) { bestM = d; best = h; }
  }
  return { hospital: best, distanceKm: Math.round(bestM / 100) / 10 };
}

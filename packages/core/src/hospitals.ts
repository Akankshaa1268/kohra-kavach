import { haversineM } from './road.ts';

export interface Hospital { name: string; city: string; lat: number; lon: number }

/**
 * Hospitals along the covered expressways, used to point an SOS at the nearest one.
 * Locations are approximate. On AWS this list can be replaced by an Amazon Location place search.
 */
export const HOSPITALS: Hospital[] = [
  // Yamuna Expressway
  { name: 'Sharda Hospital', city: 'Greater Noida', lat: 28.4734, lon: 77.483 },
  { name: 'Community Health Centre Jewar', city: 'Jewar', lat: 28.122, lon: 77.556 },
  { name: 'Nayati Medicity', city: 'Mathura', lat: 27.556, lon: 77.664 },
  { name: 'S.N. Medical College Hospital', city: 'Agra', lat: 27.1855, lon: 78.012 },
  // Agra–Lucknow and Purvanchal
  { name: 'UP University of Medical Sciences', city: 'Saifai', lat: 26.94, lon: 78.97 },
  { name: 'King George’s Medical University', city: 'Lucknow', lat: 26.869, lon: 80.915 },
  { name: 'Ram Manohar Lohia Institute', city: 'Lucknow', lat: 26.86, lon: 81.0 },
  { name: 'District Hospital Sultanpur', city: 'Sultanpur', lat: 26.26, lon: 82.07 },
  { name: 'Government Medical College Azamgarh', city: 'Azamgarh', lat: 26.08, lon: 83.14 },
  { name: 'District Hospital Ghazipur', city: 'Ghazipur', lat: 25.58, lon: 83.58 },
  // Around Delhi
  { name: 'AIIMS', city: 'New Delhi', lat: 28.567, lon: 77.21 },
  { name: 'MMG District Hospital', city: 'Ghaziabad', lat: 28.67, lon: 77.44 },
  { name: 'Civil Hospital Sonipat', city: 'Sonipat', lat: 28.99, lon: 77.02 },
  { name: 'Civil Hospital Palwal', city: 'Palwal', lat: 28.14, lon: 77.33 },
  { name: 'LLRM Medical College', city: 'Meerut', lat: 28.99, lon: 77.69 },
  // Delhi–Mumbai
  { name: 'Medanta', city: 'Gurugram', lat: 28.44, lon: 77.04 },
  { name: 'District Hospital Dausa', city: 'Dausa', lat: 26.89, lon: 76.34 },
  { name: 'District Hospital Sawai Madhopur', city: 'Sawai Madhopur', lat: 26.02, lon: 76.35 },
  { name: 'Government Medical College Kota', city: 'Kota', lat: 25.14, lon: 75.84 },
  // Maharashtra
  { name: 'MGM Hospital Kamothe', city: 'Navi Mumbai', lat: 19.02, lon: 73.1 },
  { name: 'Rural Hospital Khalapur', city: 'Khalapur', lat: 18.83, lon: 73.29 },
  { name: 'Sassoon General Hospital', city: 'Pune', lat: 18.53, lon: 73.87 },
  { name: 'AIIMS Nagpur', city: 'Nagpur', lat: 21.06, lon: 79.05 },
  { name: 'Government Medical College', city: 'Aurangabad', lat: 19.88, lon: 75.32 },
  { name: 'Shri Saibaba Hospital', city: 'Shirdi', lat: 19.77, lon: 74.48 },
  { name: 'IGM Hospital', city: 'Bhiwandi', lat: 19.3, lon: 73.06 }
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

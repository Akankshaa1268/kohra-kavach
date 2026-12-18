import { buildRoad, snapToRoad, type Road } from './road.ts';

/**
 * The expressways Kohra Kavach covers. Each one is an approximate centreline (good to a
 * kilometre or so) plus five towns along it, used for live fog (Open-Meteo) and live
 * traffic (TomTom). Swap in OpenStreetMap exports later for exact geometry.
 * dir +1 always means "towards `to`".
 */
export interface Town { name: string; lat: number; lon: number }
export interface Corridor {
  id: string;
  name: string;
  short: string;
  from: string;
  to: string;
  state: string;
  /** Why this road is on the list, one line. */
  note: string;
  road: Road;
  towns: Town[];
  /** Where the demo traffic runs, km from the start. */
  demoKm: number;
  /** Length of the road as published (the drawn centreline is shorter). */
  lengthKm: number;
}

type Pt = [number, number, string?];

const OFFICIAL_KM: Record<string, number> = { yamuna: 165, 'agra-lucknow': 302, purvanchal: 341, epe: 135, 'delhi-meerut': 96, 'mumbai-pune': 94, samruddhi: 701 };

function corridor(id: string, name: string, short: string, state: string, note: string, pts: Pt[], towns: string[], demoKm?: number): Corridor {
  const road = buildRoad(id, name, pts.map((p) => [p[0], p[1]]));
  const named = pts.filter((p) => p[2]).map((p) => ({ name: p[2]!, lat: p[0], lon: p[1] }));
  return {
    id, name, short, state, note, road,
    from: named[0]?.name ?? '',
    to: named[named.length - 1]?.name ?? '',
    towns: towns.map((t) => named.find((n) => n.name === t)!).filter(Boolean),
    demoKm: demoKm ?? Math.round(road.lengthM / 2000),
    lengthKm: OFFICIAL_KM[id] ?? Math.round(road.lengthM / 1000)
  };
}

export const CORRIDORS: Corridor[] = [
  corridor('yamuna', 'Yamuna Expressway', 'Yamuna', 'Uttar Pradesh', 'Dense winter fog and repeated pile-ups near Mathura', [
    [28.451, 77.532, 'Greater Noida'], [28.36, 77.565], [28.257, 77.586], [28.153, 77.605, 'Jewar'], [28.06, 77.622],
    [27.97, 77.64, 'Tappal'], [27.855, 77.672], [27.74, 77.705], [27.62, 77.735], [27.48, 77.78, 'Mathura'],
    [27.39, 77.84], [27.31, 77.93], [27.24, 78.02], [27.2, 78.09, 'Agra']
  ], ['Greater Noida', 'Jewar', 'Tappal', 'Mathura', 'Agra'], 124),
  corridor('agra-lucknow', 'Agra–Lucknow Expressway', 'Agra–Lucknow', 'Uttar Pradesh', 'Long straight stretches where fog crashes happen at speed', [
    [27.23, 78.18, 'Agra'], [27.17, 78.4, 'Firozabad'], [27.08, 78.62, 'Shikohabad'], [26.95, 78.98, 'Saifai'],
    [26.8, 79.5, 'Bidhuna'], [26.93, 79.85, 'Kannauj'], [26.86, 80.3, 'Bangarmau'], [26.8, 80.85, 'Lucknow']
  ], ['Agra', 'Shikohabad', 'Saifai', 'Kannauj', 'Lucknow']),
  corridor('purvanchal', 'Purvanchal Expressway', 'Purvanchal', 'Uttar Pradesh', 'Fog over the Ganga plains every December and January', [
    [26.78, 81.07, 'Lucknow'], [26.62, 81.38, 'Haidergarh'], [26.4, 81.8, 'Amethi'], [26.27, 82.07, 'Sultanpur'],
    [26.3, 82.55, 'Ambedkar Nagar'], [26.08, 83.17, 'Azamgarh'], [25.95, 83.52, 'Mau'], [25.63, 83.67, 'Ghazipur']
  ], ['Lucknow', 'Sultanpur', 'Ambedkar Nagar', 'Azamgarh', 'Ghazipur']),
  corridor('epe', 'Eastern Peripheral Expressway', 'Eastern Peripheral', 'Haryana · UP', 'Heavy truck traffic around Delhi in thick fog', [
    [28.88, 77.12, 'Kundli'], [28.9, 77.24, 'Baghpat'], [28.86, 77.37, 'Loni'], [28.73, 77.48, 'Ghaziabad'],
    [28.6, 77.56, 'Dadri'], [28.43, 77.52], [28.3, 77.4], [28.14, 77.33, 'Palwal']
  ], ['Kundli', 'Baghpat', 'Ghaziabad', 'Dadri', 'Palwal']),
  corridor('delhi-meerut', 'Delhi–Meerut Expressway', 'Delhi–Meerut', 'Delhi · UP', 'Busy commuter road with early morning fog', [
    [28.59, 77.26, 'Delhi'], [28.63, 77.33], [28.66, 77.43, 'Ghaziabad'], [28.69, 77.52, 'Dasna'],
    [28.78, 77.6], [28.85, 77.64, 'Bhojpur'], [28.95, 77.67, 'Meerut']
  ], ['Delhi', 'Ghaziabad', 'Dasna', 'Bhojpur', 'Meerut']),
  corridor('delhi-mumbai', 'Delhi–Mumbai Expressway (Sohna–Kota)', 'Delhi–Mumbai', 'Haryana · Rajasthan', 'New high speed road, winter fog in Haryana and Rajasthan', [
    [28.24, 77.07, 'Sohna'], [28.1, 77.0, 'Nuh'], [27.8, 76.98, 'Ferozepur Jhirka'], [27.55, 76.8], [27.25, 76.6],
    [26.86, 76.35, 'Dausa'], [26.56, 76.32, 'Lalsot'], [26.05, 76.35, 'Sawai Madhopur'], [25.55, 76.1], [25.2, 75.9, 'Kota']
  ], ['Sohna', 'Ferozepur Jhirka', 'Dausa', 'Sawai Madhopur', 'Kota']),
  corridor('mumbai-pune', 'Mumbai–Pune Expressway', 'Mumbai–Pune', 'Maharashtra', 'Ghat section with monsoon fog and one of India’s busiest crash records', [
    [19.03, 73.1, 'Kalamboli'], [18.98, 73.13, 'Panvel'], [18.86, 73.26, 'Khalapur'], [18.77, 73.36, 'Khandala'],
    [18.74, 73.41, 'Lonavala'], [18.73, 73.55], [18.72, 73.67, 'Talegaon'], [18.66, 73.75, 'Pune']
  ], ['Panvel', 'Khalapur', 'Khandala', 'Talegaon', 'Pune']),
  corridor('samruddhi', 'Samruddhi Mahamarg', 'Samruddhi', 'Maharashtra', 'India’s longest greenfield expressway, many high speed crashes', [
    [21.03, 79.03, 'Nagpur'], [20.75, 78.6, 'Wardha'], [20.78, 78.1, 'Dhamangaon'], [20.48, 77.48, 'Karanja'],
    [20.15, 76.57, 'Mehkar'], [19.9, 75.95, 'Jalna'], [19.87, 75.45, 'Aurangabad'], [19.92, 74.73, 'Vaijapur'],
    [19.77, 74.48, 'Shirdi'], [19.85, 74.0, 'Sinnar'], [19.7, 73.56, 'Igatpuri'], [19.3, 73.1, 'Bhiwandi']
  ], ['Nagpur', 'Karanja', 'Aurangabad', 'Shirdi', 'Igatpuri'])
];

export const ROADS: Record<string, Road> = Object.fromEntries(CORRIDORS.map((c) => [c.id, c.road]));
export const CORRIDOR_BY_ID: Record<string, Corridor> = Object.fromEntries(CORRIDORS.map((c) => [c.id, c]));

export function corridorOf(id?: string | null): Corridor {
  return (id && CORRIDOR_BY_ID[id]) || CORRIDORS[0];
}

/** The covered expressway closest to a point, and how far away it is. */
export function nearestCorridor(lat: number, lon: number): { corridor: Corridor; offsetM: number; chainageM: number } {
  let best = { corridor: CORRIDORS[0], offsetM: Infinity, chainageM: 0 };
  for (const c of CORRIDORS) {
    const s = snapToRoad(c.road, lat, lon);
    if (s.offsetM < best.offsetM) best = { corridor: c, offsetM: s.offsetM, chainageM: s.chainageM };
  }
  return best;
}

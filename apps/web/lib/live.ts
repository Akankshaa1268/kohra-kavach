'use client';
import type { Town } from '@kk/core';
import { loadConfig } from './config';

/**
 * Real data, no demo:
 *  - fog: current visibility from Open-Meteo (free, no key) at towns along an expressway
 *  - traffic: live speed and incidents from TomTom, fetched by the relay with the owner's free key
 */
export interface FogPoint { name: string; lat: number; lon: number; visibilityM: number | null }

const fogCache = new Map<string, { at: number; data: FogPoint[] }>();

export async function liveFog(towns: Town[]): Promise<FogPoint[]> {
  const key = towns.map((t) => `${t.lat},${t.lon}`).join('|');
  const hit = fogCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60000) return hit.data;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${towns.map((t) => t.lat).join(',')}&longitude=${towns.map((t) => t.lon).join(',')}&current=visibility&timezone=auto`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Open-Meteo ${r.status}`);
  const j = await r.json() as { current?: { visibility?: number } } | { current?: { visibility?: number } }[];
  const arr = Array.isArray(j) ? j : [j];
  const data = towns.map((t, i) => ({ ...t, visibilityM: typeof arr[i]?.current?.visibility === 'number' ? Math.round(arr[i].current!.visibility!) : null }));
  fogCache.set(key, { at: Date.now(), data });
  return data;
}

/** Visibility at one spot (the driver's position). */
export async function fogAt(lat: number, lon: number): Promise<number | null> {
  const [p] = await liveFog([{ name: 'here', lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100 }]);
  return p?.visibilityM ?? null;
}

export function fogWords(m: number | null): string {
  if (m == null) return 'no reading';
  if (m < 50) return 'very dense fog';
  if (m < 200) return 'dense fog';
  if (m < 500) return 'fog';
  if (m < 1000) return 'mist';
  return 'clear';
}

export const fogColor = (m: number | null) => (m == null ? '#A39A8E' : m < 200 ? '#E5482A' : m < 500 ? '#F4A81D' : '#1E8A5A');
export const fogLabel = (m: number | null) => (m == null ? '–' : m >= 10000 ? '10+ km' : m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);

export interface TrafficPoint { name: string; currentKmh: number; freeKmh: number; closed: boolean; confidence: number }
export interface TrafficIncident { kind: string; text: string; lat: number; lon: number; km: string; delayS: number }
export interface Traffic { key: boolean; ok: boolean; error?: string; points: TrafficPoint[]; incidents: TrafficIncident[]; ts: number }

export async function liveTraffic(road: string): Promise<Traffic> {
  const cfg = await loadConfig();
  if (cfg.mode !== 'local') return { key: false, ok: false, error: 'aws', points: [], incidents: [], ts: Date.now() };
  const r = await fetch(`${cfg.apiUrl}/traffic?road=${encodeURIComponent(road)}`);
  return await r.json() as Traffic;
}

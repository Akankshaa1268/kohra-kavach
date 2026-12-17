/**
 * Runs for every telemetry message (IoT Rule on kk/telemetry/+, about 1 per vehicle per second).
 * Snaps the vehicle onto the road and stores where it is, so the hazard engine can find who is behind.
 */
import { PutCommand } from '@aws-sdk/lib-dynamodb';
import { ROADS, YAMUNA, snapToRoad, directionOf, type Telemetry } from '@kk/core';
import { ddb, ttlIn } from './lib/ddb.ts';
import { env } from './lib/env.ts';

const MAX_OFFSET_M = 3000;

export const handler = async (msg: Telemetry & { road?: string }) => {
  if (!msg?.vid || typeof msg.lat !== 'number' || typeof msg.lon !== 'number') return { skipped: 'bad message' };
  const road = ROADS[msg.road ?? 'yamuna'] ?? YAMUNA;
  const snap = snapToRoad(road, msg.lat, msg.lon);
  if (snap.offsetM > MAX_OFFSET_M) return { skipped: 'off road', offsetM: Math.round(snap.offsetM) };
  const dir = directionOf(snap.bearing, msg.heading);
  await ddb.send(new PutCommand({
    TableName: env.vehicles,
    Item: {
      vid: msg.vid,
      type: msg.type ?? 'car',
      road: road.id,
      dir,
      roadDir: `${road.id}#${dir}`,
      chainageM: Math.round(snap.chainageM),
      speedKmh: Math.round(msg.speedKmh ?? 0),
      lat: msg.lat,
      lon: msg.lon,
      ts: msg.ts ?? Date.now(),
      sim: !!msg.sim,
      ttl: ttlIn(120)
    }
  }));
  return { ok: true, chainageM: Math.round(snap.chainageM), dir };
};

/**
 * Runs when a driver reads the fog from a photo (IoT Rule on kk/fog/+).
 * Stores the latest visibility for the road, so the hazard engine uses real fog for safe speeds.
 */
import { PutCommand } from '@aws-sdk/lib-dynamodb';
import { ddb, ttlIn } from './lib/ddb.ts';
import { env } from './lib/env.ts';

export const handler = async (f: { road?: string; visibilityM?: number; level?: string; km?: string; source?: string; vid?: string; ts?: number }) => {
  if (typeof f?.visibilityM !== 'number') return { skipped: true };
  await ddb.send(new PutCommand({
    TableName: env.fog,
    Item: { segment: f.road ?? 'yamuna', visibilityM: Math.round(f.visibilityM), level: f.level, km: f.km, source: f.source, vid: f.vid, ts: f.ts ?? Date.now(), ttl: ttlIn(10 * 60) }
  }));
  return { ok: true };
};

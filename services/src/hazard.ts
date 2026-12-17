/**
 * The hazard engine. Runs when a phone reports a hard brake, a stop or a crash (IoT Rule on kk/events/+).
 * Finds every vehicle behind it on the same road and direction, and sends each one its own warning.
 */
import { GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { ROADS, YAMUNA, snapToRoad, directionOf, findAffected, buildAlert, kmLabel, type VehicleEvent, type VehicleState, type HazardPoint } from '@kk/core';
import { ddb, ttlIn } from './lib/ddb.ts';
import { env } from './lib/env.ts';
import { publish } from './lib/iot.ts';

const SEARCH_M = 1300; // a little more than the longest warning range (trucks, 1.2 km)

export const handler = async (ev: VehicleEvent & { road?: string; heading?: number }) => {
  const started = Date.now();
  if (!ev?.vid || !ev.kind || ev.kind === 'sos_cancel') return { skipped: true };
  const road = ROADS[ev.road ?? 'yamuna'] ?? YAMUNA;
  const snap = snapToRoad(road, ev.lat, ev.lon);

  // Direction: trust what ingest last stored for this vehicle, else the heading in the event.
  const [prev, fogNow] = await Promise.all([
    ddb.send(new GetCommand({ TableName: env.vehicles, Key: { vid: ev.vid } })),
    ddb.send(new GetCommand({ TableName: env.fog, Key: { segment: road.id } })).catch(() => ({ Item: undefined }))
  ]);
  // Use the latest fog photo reading for this road if it is fresh, else the default.
  const fogItem = fogNow.Item as { visibilityM?: number; ts?: number } | undefined;
  const visibilityM = fogItem?.visibilityM && started - (fogItem.ts ?? 0) < 10 * 60000 ? fogItem.visibilityM : env.defaultVisibilityM;
  const dir: 1 | -1 = (prev.Item?.dir as 1 | -1) ?? directionOf(snap.bearing, ev.heading);

  const hazard: HazardPoint = {
    id: `${ev.vid}-${ev.ts ?? started}`,
    road: road.id,
    dir,
    chainageM: Math.round(snap.chainageM),
    kind: ev.kind === 'crash' ? 'crash' : ev.kind === 'stop' ? 'stop' : 'brake',
    sourceVid: ev.vid,
    ts: ev.ts ?? started
  };

  const lo = dir === 1 ? hazard.chainageM - SEARCH_M : hazard.chainageM;
  const hi = dir === 1 ? hazard.chainageM : hazard.chainageM + SEARCH_M;
  const q = await ddb.send(new QueryCommand({
    TableName: env.vehicles,
    IndexName: 'byRoadDir',
    KeyConditionExpression: 'roadDir = :rd AND chainageM BETWEEN :lo AND :hi',
    ExpressionAttributeValues: { ':rd': `${road.id}#${dir}`, ':lo': lo, ':hi': hi }
  }));
  const vehicles = (q.Items ?? []) as VehicleState[];
  const affected = findAffected(hazard, vehicles, started);
  const alerts = affected.map((a) => buildAlert(hazard, a, visibilityM, started));

  await Promise.all(alerts.map((al) => publish(`kk/alerts/${al.vid}`, al)));

  const summary = {
    type: 'hazard',
    hazard: { ...hazard, km: kmLabel(hazard.chainageM), lat: ev.lat, lon: ev.lon, vehicleType: ev.type },
    warned: alerts.length,
    critical: alerts.filter((a) => a.severity === 'CRITICAL').length,
    latencyMs: Math.max(0, Date.now() - (ev.ts ?? started))
  };
  await Promise.all([
    publish(`kk/hazards/${road.id}`, summary),
    ddb.send(new PutCommand({ TableName: env.hazards, Item: { ...summary.hazard, warned: summary.warned, active: 1, ttl: ttlIn(15 * 60) } }))
  ]);
  return summary;
};

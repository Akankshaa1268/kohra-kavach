import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stoppingDistanceM, safeSpeedKmh, YAMUNA, snapToRoad, pointAtChainage, findAffected, buildAlert, directionOf, type VehicleState } from '../src/index.ts';

test('trucks need more room to stop than cars', () => {
  assert.ok(stoppingDistanceM(60, 'truck') > stoppingDistanceM(60, 'car'));
  assert.ok(stoppingDistanceM(80, 'car') > stoppingDistanceM(40, 'car'));
});

test('safe speed drops in dense fog and is lower for trucks', () => {
  const car40 = safeSpeedKmh(40, 'car');
  assert.ok(car40 >= 20 && car40 <= 40, `car at 40 m: ${car40}`);
  assert.ok(safeSpeedKmh(40, 'truck') <= car40);
  assert.ok(safeSpeedKmh(200, 'car') > car40);
});

test('road is about 160 km and snapping round-trips', () => {
  assert.ok(YAMUNA.lengthM > 150000 && YAMUNA.lengthM < 180000, `length ${YAMUNA.lengthM}`);
  const p = pointAtChainage(YAMUNA, 126800);
  const s = snapToRoad(YAMUNA, p.lat, p.lon);
  assert.ok(Math.abs(s.chainageM - 126800) < 5);
  assert.ok(s.offsetM < 1);
  assert.equal(directionOf(s.bearing, s.bearing), 1);
  assert.equal(directionOf(s.bearing, s.bearing + 180), -1);
});

test('only vehicles behind, same direction, in range get warned, closest first', () => {
  const now = Date.now();
  const h = { id: 'h1', road: 'yamuna', dir: 1 as const, chainageM: 126800, kind: 'brake' as const, sourceVid: 'A', ts: now };
  const v = (vid: string, type: VehicleState['type'], ch: number, dir: 1 | -1 = 1, speed = 60): VehicleState => ({ vid, type, road: 'yamuna', dir, chainageM: ch, speedKmh: speed, ts: now });
  const res = findAffected(h, [
    v('A', 'car', 126800),
    v('close', 'car', 126500),
    v('far-car', 'car', 126000),
    v('far-truck', 'truck', 126000),
    v('ahead', 'car', 127000),
    v('other-side', 'car', 126500, -1)
  ], now);
  assert.deepEqual(res.map((r) => r.vehicle.vid), ['close', 'far-truck']);
  assert.equal(res[0].action, 'BRAKE_NOW');
  const alert = buildAlert(h, res[0], 40, now);
  assert.equal(alert.distanceM, 300);
  assert.match(alert.messageHi, /ब्रेक/);
});

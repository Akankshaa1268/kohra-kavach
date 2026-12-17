/** Small HTTP API: GET /state (first load for the control room) and GET /health. */
import { ScanCommand } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { ddb } from './lib/ddb.ts';
import { env } from './lib/env.ts';

const json = (status: number, body: unknown): APIGatewayProxyResultV2 => ({
  statusCode: status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body)
});

export const handler = async (e: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  const path = e.rawPath ?? '/';
  if (path.endsWith('/health')) return json(200, { ok: true, ts: Date.now() });
  if (path.endsWith('/state')) {
    const now = Date.now();
    const [v, h] = await Promise.all([
      ddb.send(new ScanCommand({ TableName: env.vehicles })),
      ddb.send(new ScanCommand({ TableName: env.hazards }))
    ]);
    const vehicles = (v.Items ?? []).filter((x) => now - Number(x.ts) < 30000);
    const hazards = (h.Items ?? []).filter((x) => now - Number(x.ts) < 3 * 60000);
    return json(200, { vehicles, hazards, ts: now });
  }
  return json(404, { error: 'not found' });
};

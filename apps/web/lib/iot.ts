'use client';
import mqtt, { type MqttClient } from 'mqtt';
import { loadConfig } from './config';
import { presignIotUrl } from './sigv4';
import { guestCredentials } from './cognito';

export interface IotConnection {
  client: MqttClient;
  publish: (topic: string, payload: unknown) => void;
  close: () => void;
}

/**
 * Connects the browser to AWS IoT Core as a guest (Cognito identity pool, no login).
 * The signed URL is refreshed every 4 minutes so automatic reconnects keep working.
 */
export async function connectIot(clientId: string, onStatus?: (s: string) => void): Promise<IotConnection> {
  const cfg = await loadConfig();
  const local = cfg.mode === 'local';
  const sign = async () => local
    ? cfg.localMqttUrl!
    : presignIotUrl(cfg.iotEndpoint, cfg.region, await guestCredentials(cfg.identityPoolId, cfg.region));
  let url = await sign();
  const refresh = local
    ? undefined
    : setInterval(async () => { try { url = await sign(); } catch { /* keep old */ } }, 4 * 60 * 1000);

  const client = mqtt.connect(url, {
    clientId,
    protocolVersion: 4,
    clean: true,
    keepalive: 30,
    reconnectPeriod: 2000,
    connectTimeout: 10000,
    transformWsUrl: () => url
  });
  client.on('connect', () => onStatus?.('live'));
  client.on('reconnect', () => onStatus?.('reconnecting'));
  client.on('offline', () => onStatus?.('offline'));
  client.on('error', (e) => onStatus?.(`error: ${e.message}`));

  return {
    client,
    publish: (topic, payload) => { client.publish(topic, JSON.stringify(payload), { qos: 0 }); },
    close: () => { if (refresh) clearInterval(refresh); client.end(true); }
  };
}

export const newId = (prefix: string) => `kk-${prefix}-${Math.random().toString(36).slice(2, 8)}`;

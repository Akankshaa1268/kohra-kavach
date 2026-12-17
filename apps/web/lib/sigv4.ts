/** Presigns an AWS IoT Core MQTT-over-WebSocket URL with SigV4, using the browser's Web Crypto. */
const enc = new TextEncoder();
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s: string) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
async function hmac(key: ArrayBuffer | Uint8Array, msg: string): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey('raw', key as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', k, enc.encode(msg));
}

export interface Creds { accessKeyId: string; secretAccessKey: string; sessionToken?: string }

export async function presignIotUrl(endpoint: string, region: string, c: Creds): Promise<string> {
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
  const date = amzDate.slice(0, 8);
  const service = 'iotdevicegateway';
  const scope = `${date}/${region}/${service}/aws4_request`;
  let qs = 'X-Amz-Algorithm=AWS4-HMAC-SHA256'
    + `&X-Amz-Credential=${encodeURIComponent(`${c.accessKeyId}/${scope}`)}`
    + `&X-Amz-Date=${amzDate}`
    + '&X-Amz-SignedHeaders=host';
  const canonical = ['GET', '/mqtt', qs, `host:${endpoint}\n`, 'host', await sha256('')].join('\n');
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, await sha256(canonical)].join('\n');
  let key = await hmac(enc.encode(`AWS4${c.secretAccessKey}`), date);
  key = await hmac(key, region);
  key = await hmac(key, service);
  key = await hmac(key, 'aws4_request');
  qs += `&X-Amz-Signature=${hex(await hmac(key, toSign))}`;
  // IoT Core wants the session token added after signing.
  if (c.sessionToken) qs += `&X-Amz-Security-Token=${encodeURIComponent(c.sessionToken)}`;
  return `wss://${endpoint}/mqtt?${qs}`;
}

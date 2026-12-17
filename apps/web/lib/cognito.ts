/**
 * Guest AWS credentials from a Cognito identity pool, fetched with plain HTTPS.
 * (The AWS SDK credential package pulls Node-only modules into the browser build.)
 */
import type { Creds } from './sigv4';

interface Cached extends Creds { expiresAt: number }
let cached: Cached | null = null;

async function call<T>(region: string, action: string, body: object): Promise<T> {
  const res = await fetch(`https://cognito-identity.${region}.amazonaws.com/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-amz-json-1.1',
      'X-Amz-Target': `AWSCognitoIdentityService.${action}`
    },
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error(`Cognito ${action} failed: ${res.status} ${await res.text()}`);
  return res.json() as Promise<T>;
}

function storedId(pool: string): string | null {
  try { return localStorage.getItem(`kk-identity:${pool}`); } catch { return null; }
}
function storeId(pool: string, id: string) {
  try { localStorage.setItem(`kk-identity:${pool}`, id); } catch { /* private mode */ }
}

export async function guestCredentials(identityPoolId: string, region: string): Promise<Creds> {
  if (cached && cached.expiresAt - Date.now() > 5 * 60 * 1000) return cached;

  const getCreds = (IdentityId: string) =>
    call<{ Credentials: { AccessKeyId: string; SecretKey: string; SessionToken: string; Expiration: number } }>(
      region, 'GetCredentialsForIdentity', { IdentityId });

  let id = storedId(identityPoolId);
  let out;
  try {
    if (!id) throw new Error('no id');
    out = await getCreds(id);
  } catch {
    id = (await call<{ IdentityId: string }>(region, 'GetId', { IdentityPoolId: identityPoolId })).IdentityId;
    storeId(identityPoolId, id);
    out = await getCreds(id);
  }
  const c = out.Credentials;
  cached = {
    accessKeyId: c.AccessKeyId,
    secretAccessKey: c.SecretKey,
    sessionToken: c.SessionToken,
    expiresAt: c.Expiration * 1000
  };
  return cached;
}

export interface AppConfig {
  region: string;
  identityPoolId: string;
  iotEndpoint: string;
  apiUrl: string;
}

let cached: Promise<AppConfig> | undefined;

/** Reads /config.json, written by `npm run deploy` from the AWS stack outputs. */
export function loadConfig(): Promise<AppConfig> {
  cached ??= fetch('/config.json', { cache: 'no-store' }).then(async (r) => {
    const c = (await r.json()) as AppConfig;
    if (!c.identityPoolId || c.identityPoolId.startsWith('REPLACE')) {
      throw new Error('AWS is not set up yet: run "npm run deploy" to fill public/config.json.');
    }
    return c;
  });
  return cached;
}

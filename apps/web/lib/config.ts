export interface AppConfig {
  /** 'local' = the laptop relay (npm run local); 'aws' = the deployed stack. */
  mode: 'local' | 'aws';
  region: string;
  identityPoolId: string;
  iotEndpoint: string;
  apiUrl: string;
  /** Local mode only: the relay's WebSocket URL. */
  localMqttUrl?: string;
}

let cached: Promise<AppConfig> | undefined;

/**
 * Reads /config.json. `npm run deploy` writes the AWS values into it;
 * until then it says {"mode":"local"} and the app talks to the relay on the same computer.
 */
export function loadConfig(): Promise<AppConfig> {
  cached ??= fetch('/config.json', { cache: 'no-store' }).then(async (r) => {
    const raw = (await r.json()) as Partial<AppConfig> & { localPort?: number };
    if (raw.mode === 'local' || !raw.identityPoolId || raw.identityPoolId.startsWith('REPLACE')) {
      const host = window.location.hostname || 'localhost';
      const port = raw.localPort ?? 8787;
      return {
        mode: 'local',
        region: raw.region ?? 'ap-south-1',
        identityPoolId: '',
        iotEndpoint: '',
        apiUrl: `http://${host}:${port}`,
        localMqttUrl: `ws://${host}:${port}/mqtt`
      };
    }
    return { ...(raw as AppConfig), mode: 'aws', apiUrl: raw.apiUrl!.replace(/\/+$/, '') };
  });
  return cached;
}

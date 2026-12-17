import { IoTDataPlaneClient, PublishCommand } from '@aws-sdk/client-iot-data-plane';
import { env } from './env.ts';

let client: IoTDataPlaneClient | undefined;

/** Publish JSON to an MQTT topic through IoT Core (alerts, hazards). */
export async function publish(topic: string, payload: unknown, qos: 0 | 1 = 1): Promise<void> {
  client ??= new IoTDataPlaneClient({ endpoint: `https://${env.iotEndpoint}` });
  await client.send(new PublishCommand({ topic, qos, payload: new TextEncoder().encode(JSON.stringify(payload)) }));
}

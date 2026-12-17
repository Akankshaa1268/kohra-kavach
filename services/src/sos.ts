/**
 * Runs when a phone sends an SOS after a crash with no "I'm OK" (IoT Rule on kk/sos/+).
 * Sends the exact km, a map link and the nearest hospital to the SOS topic (email or SMS subscribers).
 */
import { SNSClient, PublishCommand } from '@aws-sdk/client-sns';

const sns = new SNSClient({});

interface Sos { vid: string; type: string; km: string; lat: number; lon: number; ts: number; hospital?: { name: string; city: string; distanceKm: number } }

export const handler = async (s: Sos) => {
  if (!s?.vid || typeof s.lat !== 'number') return { skipped: true };
  const when = new Date(s.ts ?? Date.now()).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
  const lines = [
    `Crash with no response from the driver.`,
    `Vehicle: ${s.type} (${s.vid})`,
    `Where: Yamuna Expressway, ${s.km}`,
    `Map: https://www.google.com/maps?q=${s.lat},${s.lon}`,
    s.hospital ? `Nearest hospital: ${s.hospital.name}, ${s.hospital.city}, about ${s.hospital.distanceKm} km` : '',
    `Time: ${when}`,
    `Vehicles behind have already been warned by Kohra Kavach.`
  ].filter(Boolean);
  await sns.send(new PublishCommand({
    TopicArn: process.env.SOS_TOPIC_ARN,
    Subject: `Kohra Kavach SOS at ${s.km}`.slice(0, 99),
    Message: lines.join('\n')
  }));
  return { sent: true };
};

/**
 * The AI endpoints behind the HTTP API:
 *   POST /fog      a road photo in, Bedrock (Amazon Nova Lite, vision) estimates visibility
 *   POST /copilot  a driver's question in Hindi or English, Bedrock answers from live road facts
 *   POST /speak    text in, Amazon Polly (voice Kajal, Hindi and Indian English) speaks it
 */
import { BedrockRuntimeClient, ConverseCommand, type ContentBlock } from '@aws-sdk/client-bedrock-runtime';
import { PollyClient, SynthesizeSpeechCommand } from '@aws-sdk/client-polly';
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';

const bedrock = new BedrockRuntimeClient({});
const polly = new PollyClient({});
const MODEL = process.env.MODEL_ID ?? 'apac.amazon.nova-lite-v1:0';

const json = (status: number, body: unknown): APIGatewayProxyResultV2 => ({
  statusCode: status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body)
});

async function converse(system: string, content: ContentBlock[], maxTokens = 300): Promise<string> {
  const r = await bedrock.send(new ConverseCommand({
    modelId: MODEL,
    system: [{ text: system }],
    messages: [{ role: 'user', content }],
    inferenceConfig: { maxTokens, temperature: 0.2 }
  }));
  return (r.output?.message?.content ?? []).map((c) => c.text ?? '').join('').trim();
}

async function fog(body: { imageBase64?: string }) {
  if (!body.imageBase64) return json(400, { error: 'imageBase64 missing' });
  const text = await converse(
    'You estimate road visibility in fog from a single photo taken from a vehicle on an Indian highway. ' +
    'Reply with JSON only, no prose: {"visibilityM": number, "level": "dense"|"thick"|"moderate"|"light", "reason": string}. ' +
    'visibilityM is how far ahead, in metres, a driver can clearly see the road and vehicles. Dense fog is under 50 m. Keep reason under 15 words.',
    [{ image: { format: 'jpeg', source: { bytes: Buffer.from(body.imageBase64, 'base64') } } }, { text: 'Estimate the visibility in this photo.' }],
    150
  );
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return json(502, { error: 'no reading', raw: text.slice(0, 200) });
  const r = JSON.parse(m[0]) as { visibilityM: number; level: string; reason: string };
  return json(200, { visibilityM: Math.max(10, Math.min(1000, Math.round(Number(r.visibilityM) || 40))), level: r.level, reason: r.reason });
}

async function copilot(body: { question?: string; lang?: 'hi' | 'en'; context?: unknown }) {
  if (!body.question) return json(400, { error: 'question missing' });
  const hindi = body.lang !== 'en';
  const answer = await converse(
    'You are Kohra Kavach, a voice co-pilot for drivers in fog on the Yamuna Expressway. ' +
    `Answer in ${hindi ? 'simple spoken Hindi (Devanagari)' : 'simple spoken English'}, at most two short sentences, so it can be read aloud while driving. ` +
    'Use only the facts in LIVE ROAD FACTS. If something is not in the facts, say you do not know. ' +
    'Always put safety first: if the driver is above the safe speed, tell them to slow down. For emergencies, mention 112.',
    [{ text: `LIVE ROAD FACTS: ${JSON.stringify(body.context ?? {})}\n\nDRIVER ASKS: ${body.question}` }],
    200
  );
  return json(200, { answer });
}

async function speakText(body: { text?: string; lang?: 'hi' | 'en' }) {
  if (!body.text) return json(400, { error: 'text missing' });
  const r = await polly.send(new SynthesizeSpeechCommand({
    Engine: 'neural',
    VoiceId: 'Kajal',
    LanguageCode: body.lang === 'en' ? 'en-IN' : 'hi-IN',
    OutputFormat: 'mp3',
    Text: body.text.slice(0, 600)
  }));
  const bytes = await r.AudioStream!.transformToByteArray();
  return json(200, { audio: Buffer.from(bytes).toString('base64') });
}

export const handler = async (e: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  const path = e.rawPath ?? '/';
  let body: Record<string, unknown> = {};
  try { body = JSON.parse(e.isBase64Encoded ? Buffer.from(e.body ?? '', 'base64').toString() : e.body ?? '{}'); } catch { return json(400, { error: 'bad json' }); }
  try {
    if (path.endsWith('/fog')) return await fog(body);
    if (path.endsWith('/copilot')) return await copilot(body);
    if (path.endsWith('/speak')) return await speakText(body);
    return json(404, { error: 'not found' });
  } catch (err) {
    console.error(err);
    return json(502, { error: (err as Error).name ?? 'error' });
  }
};

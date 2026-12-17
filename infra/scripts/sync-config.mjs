// Copies the deployed stack's outputs into the website's public config (none of these are secrets).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outputs = JSON.parse(readFileSync(resolve(here, '../cdk-outputs.json'), 'utf8'));
const o = outputs.KohraKavachStack;
if (!o) throw new Error('KohraKavachStack outputs not found. Run the deploy first.');
const config = { mode: 'aws', region: o.Region, identityPoolId: o.IdentityPoolId, iotEndpoint: o.IotEndpoint, apiUrl: o.ApiUrl };
const target = resolve(here, '../../apps/web/public/config.json');
writeFileSync(target, JSON.stringify(config, null, 2) + '\n');
console.log('Wrote', target, config);

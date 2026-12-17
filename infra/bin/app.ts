import { App } from 'aws-cdk-lib';
import { KohraKavachStack } from '../lib/stack.ts';

const app = new App();
new KohraKavachStack(app, 'KohraKavachStack', {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: process.env.CDK_DEFAULT_REGION ?? 'ap-south-1' },
  description: 'Kohra Kavach – fog crash shield (Winter Hacks 2026)'
});

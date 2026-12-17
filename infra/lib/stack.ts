import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Stack, type StackProps, CfnOutput, Duration, RemovalPolicy, Aws } from 'aws-cdk-lib';
import type { Construct } from 'constructs';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as iot from 'aws-cdk-lib/aws-iot';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subs from 'aws-cdk-lib/aws-sns-subscriptions';
import { HttpApi, HttpMethod, CorsHttpMethod } from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { AwsCustomResource, AwsCustomResourcePolicy, PhysicalResourceId } from 'aws-cdk-lib/custom-resources';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');

export class KohraKavachStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    // ---------- Storage ----------
    const vehicles = new dynamodb.Table(this, 'Vehicles', {
      partitionKey: { name: 'vid', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'ttl',
      removalPolicy: RemovalPolicy.DESTROY
    });
    vehicles.addGlobalSecondaryIndex({
      indexName: 'byRoadDir',
      partitionKey: { name: 'roadDir', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'chainageM', type: dynamodb.AttributeType.NUMBER }
    });
    const hazards = new dynamodb.Table(this, 'Hazards', {
      partitionKey: { name: 'id', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'ttl',
      removalPolicy: RemovalPolicy.DESTROY
    });
    const fog = new dynamodb.Table(this, 'Fog', {
      partitionKey: { name: 'segment', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'ttl',
      removalPolicy: RemovalPolicy.DESTROY
    });

    // ---------- IoT endpoint (account specific) ----------
    const endpoint = new AwsCustomResource(this, 'IotEndpointLookup', {
      onUpdate: {
        service: 'Iot',
        action: 'describeEndpoint',
        parameters: { endpointType: 'iot:Data-ATS' },
        physicalResourceId: PhysicalResourceId.of('kk-iot-endpoint')
      },
      policy: AwsCustomResourcePolicy.fromSdkCalls({ resources: AwsCustomResourcePolicy.ANY_RESOURCE }),
      installLatestAwsSdk: false
    });
    const iotEndpoint = endpoint.getResponseField('endpointAddress');

    // ---------- Lambdas ----------
    const common = {
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 512,
      timeout: Duration.seconds(10),
      projectRoot: root,
      depsLockFilePath: path.join(root, 'package-lock.json'),
      logRetention: logs.RetentionDays.ONE_WEEK,
      bundling: { minify: true, sourceMap: true, target: 'node22' },
      environment: {
        VEHICLES_TABLE: vehicles.tableName,
        HAZARDS_TABLE: hazards.tableName,
        FOG_TABLE: fog.tableName,
        IOT_ENDPOINT: iotEndpoint,
        DEFAULT_VISIBILITY_M: '40',
        NODE_OPTIONS: '--enable-source-maps'
      }
    };
    const ingestFn = new NodejsFunction(this, 'IngestFn', { ...common, entry: path.join(root, 'services/src/ingest.ts'), handler: 'handler' });
    const hazardFn = new NodejsFunction(this, 'HazardFn', { ...common, entry: path.join(root, 'services/src/hazard.ts'), handler: 'handler', memorySize: 1024 });
    const apiFn = new NodejsFunction(this, 'ApiFn', { ...common, entry: path.join(root, 'services/src/api.ts'), handler: 'handler' });
    const aiFn = new NodejsFunction(this, 'AiFn', {
      ...common, entry: path.join(root, 'services/src/ai.ts'), handler: 'handler', memorySize: 1024, timeout: Duration.seconds(29),
      environment: { ...common.environment, MODEL_ID: process.env.KK_MODEL_ID ?? 'apac.amazon.nova-lite-v1:0' }
    });
    aiFn.addToRolePolicy(new iam.PolicyStatement({ actions: ['bedrock:InvokeModel', 'bedrock:InvokeModelWithResponseStream'], resources: ['*'] }));
    aiFn.addToRolePolicy(new iam.PolicyStatement({ actions: ['polly:SynthesizeSpeech'], resources: ['*'] }));

    // ---------- Crash SOS: an SNS topic that emails (or texts) whoever subscribes ----------
    const fogFn = new NodejsFunction(this, 'FogFn', { ...common, entry: path.join(root, 'services/src/fog.ts'), handler: 'handler' });
    fog.grantWriteData(fogFn);

    const sosTopic = new sns.Topic(this, 'SosTopic', { displayName: 'Kohra Kavach SOS' });
    if (process.env.SOS_EMAIL) sosTopic.addSubscription(new subs.EmailSubscription(process.env.SOS_EMAIL));
    const sosFn = new NodejsFunction(this, 'SosFn', { ...common, entry: path.join(root, 'services/src/sos.ts'), handler: 'handler', environment: { ...common.environment, SOS_TOPIC_ARN: sosTopic.topicArn } });
    sosTopic.grantPublish(sosFn);

    vehicles.grantWriteData(ingestFn);
    vehicles.grantReadData(hazardFn);
    hazards.grantWriteData(hazardFn);
    fog.grantReadData(hazardFn);
    vehicles.grantReadData(apiFn);
    hazards.grantReadData(apiFn);
    const publishKk = new iam.PolicyStatement({
      actions: ['iot:Publish'],
      resources: [`arn:${Aws.PARTITION}:iot:${Aws.REGION}:${Aws.ACCOUNT_ID}:topic/kk/*`]
    });
    hazardFn.addToRolePolicy(publishKk);

    // ---------- IoT rules: MQTT topics → Lambdas ----------
    const rule = (name: string, sql: string, fn: lambda.IFunction) => {
      const r = new iot.CfnTopicRule(this, name, {
        topicRulePayload: { sql, awsIotSqlVersion: '2016-03-23', ruleDisabled: false, actions: [{ lambda: { functionArn: fn.functionArn } }] }
      });
      fn.addPermission(`${name}Invoke`, { principal: new iam.ServicePrincipal('iot.amazonaws.com'), sourceArn: r.attrArn });
      return r;
    };
    rule('TelemetryRule', "SELECT * FROM 'kk/telemetry/+'", ingestFn);
    rule('EventsRule', "SELECT * FROM 'kk/events/+'", hazardFn);
    rule('SosRule', "SELECT * FROM 'kk/sos/+'", sosFn);
    rule('FogRule', "SELECT * FROM 'kk/fog/+'", fogFn);

    // ---------- Guest access for browsers (no login screen) ----------
    const pool = new cognito.CfnIdentityPool(this, 'GuestPool', { allowUnauthenticatedIdentities: true, identityPoolName: 'kohra_kavach_guests' });
    const guestRole = new iam.Role(this, 'GuestRole', {
      assumedBy: new iam.FederatedPrincipal('cognito-identity.amazonaws.com', {
        StringEquals: { 'cognito-identity.amazonaws.com:aud': pool.ref },
        'ForAnyValue:StringLike': { 'cognito-identity.amazonaws.com:amr': 'unauthenticated' }
      }, 'sts:AssumeRoleWithWebIdentity'),
      description: 'Browsers may only use the kk/* MQTT topics'
    });
    const arn = (res: string) => `arn:${Aws.PARTITION}:iot:${Aws.REGION}:${Aws.ACCOUNT_ID}:${res}`;
    guestRole.addToPolicy(new iam.PolicyStatement({ actions: ['iot:Connect'], resources: [arn('client/kk-*')] }));
    guestRole.addToPolicy(new iam.PolicyStatement({ actions: ['iot:Publish'], resources: [arn('topic/kk/telemetry/*'), arn('topic/kk/events/*'), arn('topic/kk/sos/*'), arn('topic/kk/fog/*')] }));
    guestRole.addToPolicy(new iam.PolicyStatement({ actions: ['iot:Subscribe'], resources: [arn('topicfilter/kk/*')] }));
    guestRole.addToPolicy(new iam.PolicyStatement({ actions: ['iot:Receive'], resources: [arn('topic/kk/*')] }));
    new cognito.CfnIdentityPoolRoleAttachment(this, 'GuestPoolRoles', { identityPoolId: pool.ref, roles: { unauthenticated: guestRole.roleArn } });

    // ---------- HTTP API ----------
    const api = new HttpApi(this, 'Api', {
      corsPreflight: { allowOrigins: ['*'], allowMethods: [CorsHttpMethod.GET, CorsHttpMethod.POST, CorsHttpMethod.OPTIONS], allowHeaders: ['content-type'] }
    });
    const apiInt = new HttpLambdaIntegration('ApiInt', apiFn);
    api.addRoutes({ path: '/state', methods: [HttpMethod.GET], integration: apiInt });
    api.addRoutes({ path: '/health', methods: [HttpMethod.GET], integration: apiInt });
    const aiInt = new HttpLambdaIntegration('AiInt', aiFn);
    for (const p of ['/fog', '/copilot', '/speak']) api.addRoutes({ path: p, methods: [HttpMethod.POST], integration: aiInt });

    // ---------- Outputs (copied into apps/web/public/config.json by sync-config) ----------
    new CfnOutput(this, 'Region', { value: Aws.REGION });
    new CfnOutput(this, 'IdentityPoolId', { value: pool.ref });
    new CfnOutput(this, 'IotEndpoint', { value: iotEndpoint });
    new CfnOutput(this, 'ApiUrl', { value: api.apiEndpoint });
    new CfnOutput(this, 'SosTopicArn', { value: sosTopic.topicArn });
  }
}

# Kohra Kavach · कोहरा कवच

**Fog crash shield for Indian highways.** When one vehicle brakes hard in fog, every vehicle behind it on the same road gets a loud, personal warning in under a second. No new cars or hardware, just phones and AWS.

> Built for WeMakeDevs × AWS Winter Hacks 2026 · Team Gajar Ka Halwa Era

## Why
- India recorded **1,84,769 road deaths in 2025**, the highest ever (MoRTH, *Road Accidents in India 2025*).
- **25.9%** of crashes were rear-end "hit from back" crashes, the crash fog causes.
- On **16 Dec 2025**, a fog pileup on the Yamuna Expressway near Mathura killed **13 people**. The drivers behind never saw the first stop.

## How it works
1. A phone feels a hard brake (motion sensor or GPS) and sends it to **AWS IoT Core**.
2. A **Lambda** hazard engine finds every vehicle behind it, on the same road and direction, inside its own warning range (trucks 1.2 km, buses 1 km, cars 500 m), using **DynamoDB**.
3. Each one gets its own warning: red screen, distance countdown, vibration, and a voice in Hindi or English, plus a safe speed for the fog.

## Architecture
```
 PHONE /drive          LAPTOP /control         LAPTOP /simulate
      |  MQTT over WebSocket (Cognito guest credentials, kk/* only)
      v
 AWS IoT Core ── kk/telemetry/+ ──> ingest λ ──> DynamoDB (vehicles, by road + km)
             ── kk/events/+   ──> hazard λ ──> finds who's behind ──> kk/alerts/{vehicle}
                                              └─> kk/hazards/{road} (control room)
 API Gateway ──> api λ (GET /state)
 Hosting: AWS Amplify · Infra: AWS CDK · Region: ap-south-1 (Mumbai)
```

## Repo
| Folder | What |
|---|---|
| `packages/core` | Shared logic: vehicle profiles, stopping distance, safe speed, road snapping, who-to-warn. Tested. |
| `services` | Lambda handlers: `ingest`, `hazard`, `api`. |
| `infra` | AWS CDK stack (everything in AWS). |
| `apps/web` | Next.js static site: `/drive`, `/control`. |

## Run it
```bash
npm install
npm test                 # core logic tests
npm run deploy           # deploys AWS + writes apps/web/public/config.json (needs AWS credentials)
npm run dev              # http://localhost:3000/drive  and  /control
```
First deploy in a new account/region also needs: `npx cdk bootstrap` (run inside `infra/`).

## Status
Day 1 of the build (Dec 17). Simulator, Polly voice, crash SOS, AI fog vision, voice co-pilot and the 3D control room are next.

# Kohra Kavach (कोहरा कवच)

**Fog hides the road. Not the danger.**

When one vehicle brakes hard in fog, every vehicle behind it gets a warning on its phone in milliseconds: a red screen, a vibration and a voice in Hindi or English. Heavy trucks and buses are warned first, because they need the most room to stop. It covers 8 of India's major expressways and finds the one you are on from your location.

Built solo for WeMakeDevs × AWS Winter Hacks 2026.

## Why

On 16 December 2025, buses and cars piled up in dense fog on the Yamuna Expressway near Mathura and caught fire. Thirteen people died. Nobody behind could see the first vehicle stop. India lost 1,84,769 people on its roads in 2025, and about a quarter of crashes are rear end crashes, which is exactly the crash fog causes.

In fog you can see about 40 metres. At 80 km/h a car needs about 80 metres to stop and a loaded truck needs well over 100. The only way to stop in time is to know before you can see.

## What it does

| | |
|---|---|
| **Hard brake to warning in milliseconds** | A phone that feels a hard brake (or a driver tapping the button) sends an event. The backend finds every vehicle on the same road, in the same direction, behind it and inside its warning range, and sends each one its own warning. |
| **Heavy vehicles first** | Trucks are warned 1.2 km back, buses 1 km, cars and bikes 500 m. Close vehicles get **BRAKE NOW**, further ones get **SLOW DOWN** with a safe speed. |
| **Chain reaction protection** | A vehicle that has to stop reports its own stop, so the warning ripples back down the queue the way a pileup would, but ahead of it. |
| **8 expressways** | Yamuna, Agra–Lucknow, Purvanchal, Eastern Peripheral, Delhi–Meerut, Delhi–Mumbai (Sohna–Kota), Mumbai–Pune and Samruddhi. Pick one, or tap **Use my location** and the app switches to the nearest. In Real GPS mode it switches on its own as you drive. |
| **Live fog** | Current visibility along each expressway from Open-Meteo, in the control room and on the driver screen. |
| **Live traffic** | Live speed against normal speed at five points on each road, plus reported accidents and closures, from the TomTom Traffic API (free key, kept on the laptop). |
| **Safe speed for the fog** | Safe speed is the speed at which you can stop inside 60% of what you can see, using reaction time and braking for each vehicle type. |
| **AI fog vision** | Take a photo of the road. Amazon Bedrock (Nova Lite, vision) estimates the visibility and the app sets a new safe speed. Without AWS, an on-device haze estimate is used. |
| **Hindi voice co-pilot** | Ask "कितना कोहरा है आगे?" and get a spoken answer built from live road data: fog, safe speed, the nearest hazard ahead, the nearest hospital. Bedrock answers, Amazon Polly (voice Kajal) speaks. |
| **Crash SOS** | A crash (a 4g jolt, or the demo button) warns the traffic behind straight away, then asks "क्या आप ठीक हैं?" for 10 seconds. With no answer it sends an SOS with the exact km and the nearest hospital, through Amazon SNS, and shows it in the control room. |
| **Control room** | One screen for highway police, per expressway: live map, every vehicle, hazard, warning and SOS, live fog and traffic, and a **Demo / Live** switch. Demo runs a traffic simulator to show chain reactions. Live shows only real phones and real data. |

## Real data and demo data

| | Demo mode | Live mode |
|---|---|---|
| Vehicles | 12 simulated vehicles plus any phone | only phones running Kohra Kavach on that road |
| Fog | 40 m test fog, or a driver's photo | Open-Meteo visibility, or a driver's photo |
| Traffic speed and incidents | TomTom (when a key is set) | TomTom (when a key is set) |

There is no public live count of vehicles on Indian expressways, so the vehicle count is the phones on the network. TomTom's speed data shows how busy each stretch is.

## Three screens

* `/` the landing page
* `/drive` the driver screen for a phone (demo drive or real GPS)
* `/control` the control room for a laptop, one screen, no scrolling

## Architecture

```
 phones (driver screen)                        laptop (control room)
   │  telemetry every 1 s, events, SOS, fog       │  subscribes to everything
   ▼                                              ▼
 AWS IoT Core  (MQTT over WebSocket, guest access through a Cognito identity pool)
   │ IoT rules
   ├── kk/telemetry/+ ──► Lambda ingest ──► DynamoDB vehicles (GSI by road and direction, sorted by km)
   ├── kk/events/+    ──► Lambda hazard ──► finds who is behind ──► publishes kk/alerts/{vehicle} and kk/hazards/{road}
   ├── kk/fog/+       ──► Lambda fog    ──► DynamoDB fog (latest visibility per road, used for safe speeds)
   └── kk/sos/+       ──► Lambda sos    ──► Amazon SNS (email or SMS)

 HTTP API (API Gateway) ──► Lambda api  GET /state
                        └─► Lambda ai   POST /fog (Bedrock vision), /copilot (Bedrock), /speak (Polly)

 Browser ──► Open-Meteo (live visibility)      Relay ──► TomTom Traffic API (live speed, incidents)

 Hosting: AWS Amplify (static Next.js export).  Infrastructure: AWS CDK, one stack.
```

The warning logic lives in one shared package, `packages/core`, used by the Lambdas, the browser and the local relay, so all three always agree.

## AWS

| Service | Job |
|---|---|
| IoT Core | live two way pipe to every phone |
| Lambda | ingest, hazard engine, fog, SOS, AI, API |
| DynamoDB | where every vehicle is right now, and the latest fog per road |
| Cognito identity pool | guest credentials, no login while driving |
| API Gateway (HTTP API) | state, fog vision, co-pilot, voice |
| Bedrock (Amazon Nova Lite) | reads fog from a photo, answers the co-pilot |
| Polly (Kajal, neural) | speaks Hindi and Indian English |
| SNS | crash SOS |
| Amplify | hosting |

AWS open source used: **AWS CDK** (the whole stack as TypeScript, including a custom resource that looks up the IoT endpoint) and the **AWS SDK for JavaScript v3** (DynamoDB document client, IoT data plane, Bedrock runtime, Polly, SNS) inside the Lambdas.

## Run it on your laptop (no AWS account needed)

```bash
npm install
npm run build:web
npm run local        # relay on http://localhost:8787 (stands in for IoT Core and the Lambdas)
```

Open `http://localhost:8787/control/` and press **Start traffic**, then **Trigger incident**. Open `http://localhost:8787/drive/` in another tab, pick a vehicle and press **Start driving**. Phones on the same Wi-Fi can open the address the relay prints.

For live traffic, make a free key at developer.tomtom.com and put it in `local/tomtom-key.txt` (this file is ignored by git), or set `TOMTOM_KEY`. Results are cached for 10 minutes to stay inside the free daily limit.

On Windows, double-click `start-local.bat` to do all of this.

### Try phone to phone with two tabs

1. Open `/drive/` in one tab, pick **Car**, keep **Demo drive** and press **Start driving**.
2. A few seconds later open `/drive/` in a second tab, pick **Truck** and press **Start driving**. It joins at the same spot, just behind the car.
3. Press **Hard brake** in the car tab. The truck tab turns red with BRAKE NOW and stops in time.

## Host it for free (Render)

`render.yaml` runs the same relay as one free web service: the site, the MQTT broker and the hazard engine on one address. In Render pick **New > Blueprint**, choose this repo and add your `TOMTOM_KEY`. The free plan sleeps after 15 minutes, so the first visit takes about a minute to wake up. This stands in for the AWS stack until it is deployed.

## Deploy to AWS

```bash
aws configure                 # region ap-south-1
cd infra && npx cdk bootstrap
cd .. && npm run deploy       # deploys the stack and writes apps/web/public/config.json
```

Set `SOS_EMAIL` before deploying to get crash SOS emails. Then connect the repo in the Amplify console; it builds with `amplify.yml`. On Windows, `deploy.bat` does all of this.

## Repo

```
packages/core   physics, expressways, road geometry, hazard engine, hospitals (shared)
services        Lambda handlers: ingest, hazard, fog, api, ai, sos
infra           CDK stack
apps/web        Next.js app: landing, driver screen, control room
local           the local relay
```

Tests: `npm test`

## Safety

Never touch your phone while driving. Warnings are spoken and the screen is readable at a glance.

## Data

MoRTH, Road Accidents in India 2025. PTI and Hindustan Times reporting on the Mathura pileup, 16 and 17 December 2025. Live visibility from Open-Meteo. Live traffic from TomTom. Expressway centrelines and hospital locations are approximate (good to about a kilometre); road lengths shown are the published lengths.

# PQC Readiness for Dynatrace

A Dynatrace SaaS app that shows how ready your endpoints are for post-quantum cryptography (PQC). It reads logs,
synthetic results, spans, security events and OneAgent data, and turns them into one readiness score.

- **Summary**: readiness score, coverage, trend and next actions
- **Endpoints, Certificates, Libraries, Data sources**: the evidence behind the score
- **Guide**: which data to send, which synthetic monitors to create, and a check that each source works
- **Demo mode**: every page with sample data from a fictional bank
- **DQL on every widget**: select **DQL** at the bottom right to see the query. Turn on **Edit** to change it, preview the
  result, and save it for yourself or for everyone

## You also need the TLS probe

Dynatrace does not record the key exchange group, which is the main sign of PQC protection. A small
[TLS probe](probe/README.md) that runs outside Dynatrace supplies it. Without the probe, or web server logs that record
the group, the app shows "Not enough data" instead of a score. Demo mode works without any setup.

## Install

You need Node.js 20.19 or later, and permission to install apps in your Dynatrace environment.

```bash
npm ci
export DT_APP_ENVIRONMENT_URL="https://<your-environment-id>.apps.dynatrace.com/"
npm run start    # try it locally against your environment
npm run deploy   # install it for everyone in the environment
```

The commands open a browser to sign in. You can set `environmentUrl` in `app.config.json` instead of the variable.

Then open the app, turn on **Demo** to look around, and follow **Guide** to connect your own data.

### Permissions

People need read access to the data the app queries: logs, events, spans, security events, entities and Smartscape.
`app.config.json` lists each scope and why it is needed. Saving a query for everyone, or changing the score settings, also
needs `app-settings:objects:write`.

### Cost

Each visit runs DQL queries, and each log query stops after 10 GB scanned. In an environment with many logs, put the probe
results in their own bucket. The guide shows how.

## How the score works

Each endpoint earns up to 100 points: key exchange 45, protocol 20, crypto library 20, certificate 15. The score is the
average, weighted by criticality. Endpoints without evidence lower the coverage, not the score. Below 50% coverage there is
no score, and "Ready" needs 90 points and 80% coverage. All of these are starting points that you can change in Settings.
They are not an industry standard.

Dynatrace limits settings to 100 listed endpoints, and to 5000 characters for a query saved for everyone.

## Not yet proven

- The queries for nginx logs, CloudTrail and synthetic results follow the published formats and return the right columns
  for sample records. They have not run on real records of those kinds.
- The app installs in a Dynatrace environment, and saving queries and settings works against its real storage. The tests
  ran the production build outside the Dynatrace page, so features the page itself adds, such as **Open with**, are not
  covered.
- AWS load balancer logs are not read yet.

## Develop

```bash
npm run lint && npm run typecheck && npm test && npm run build
python3 -m unittest discover tests   # probe; the handshake tests need OpenSSL 3.5+
```

Scoring rules are in `ui/app/model/scoring.ts`, built-in queries in `ui/app/model/queries.ts`, and sample data in
`ui/app/model/demo.ts`.

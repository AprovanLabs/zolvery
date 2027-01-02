# Telemetry

Optional measurements of how Zolvery is used and how well it runs, sent over OTLP/HTTP to PostHog. See the [decision](../../../../docs/decisions/2027-01-01-otlp-telemetry.md).

`zolvery/telemetry` (`packages/kit/src/telemetry`) is the one implementation. This feature uses it on the server and `apps/web/src/analytics/measure.ts` uses it in browsers.

## Turning it on

| Setting                    | Meaning                                                                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `ZOLVERY_TELEMETRY`        | `posthog` turns it on. Unset or `off` leaves it off. An address on localhost sends to an OTLP receiver there, for trying it.    |
| `ZOLVERY_TELEMETRY_SAMPLE` | Share of website requests traced and of consenting visits measured in the browser. Default `0.1`. `0` keeps only server totals. |
| `ZOLVERY_RELEASE`          | Names the release. Defaults to the build id of the web app, the same `build` website analytics reports.                         |

`posthog` uses `POSTHOG_PROJECT_TOKEN` and `POSTHOG_HOST`, and posts to `/i/v1/metrics`, `/i/v1/traces`, and `/i/v1/logs`. The token alone turns nothing on. Development and local servers never reach PostHog.

Browsers take part only when [website analytics](../analytics/README.md) is also on and the visitor takes part in it.

In PostHog, open Metrics and choose Enable metrics to see the viewer. Filter on the services `zolvery-server` and `zolvery-web`. A `200` from the metrics endpoint doesn't prove delivery, so check that data arrives. On a paid plan, set a billing limit for logs, which traces share. Leave retention at its defaults: `/privacy` promises at most 30 days.

## Measuring something

Every request, recurring job, and rules run is measured already. To count another thing players do, add its route to `ACTIONS` in `metrics.ts`. For anything else, declare the measurement once and record it:

```ts
import { counter, duration, signal } from 'zolvery/telemetry';
import { telemetry } from '../core/app';

const sent = counter('zolvery.mail.sent', { result: ['sent', 'bounced'] });
const took = duration('zolvery.mail.duration');
const bounced = signal('mail.bounced', 'warn');

telemetry(app).count(sent, { result: 'sent' });
await telemetry(app).time(took, { name: 'mail send', kind: 'client' }, () => send());
telemetry(app).log(bounced);
```

- `counter`, `gauge`, and `duration` (milliseconds) are metrics. `signal` is a log line.
- List each dimension's values. Anything else is counted as `other`. `NAMED` accepts names written in code, such as features and flags.
- `start` and `time` put every run in the histogram and keep a sample, plus failures, as spans. `span.child()` and `span.part()` add steps inside a kept trace.
- `before(fn)` sets gauges just ahead of each export.
- `telemetry(app)` does nothing while telemetry is off. Look it up at request time or in `onStart`.
- In tests, start `telemetryFeature({ to })` with a `collector()` from `zolvery/telemetry/testing`.

## What is sent

Everything carries `service.name`, `service.version` (the release), and `deployment.environment`.

| Metric                                               | Dimensions                                                       |
| ---------------------------------------------------- | ---------------------------------------------------------------- |
| `zolvery.requests`                                   | `feature`, `outcome`: `ok`, `refused`, `limited`, `failed`       |
| `zolvery.request.duration`                           | `feature`                                                        |
| `zolvery.requests.turned_away`                       | `why`: `busy`, `limited`                                         |
| `zolvery.actions`                                    | `action`, from `ACTIONS`                                         |
| `zolvery.matches.finished`                           | `kind`                                                           |
| `zolvery.tables.events`                              | `event`, `pace`                                                  |
| `zolvery.errors`                                     | `feature`, `kind`                                                |
| `zolvery.rules.wait`, `.duration`, `.runs`, `.queue` | `lane` or `outcome`                                              |
| `zolvery.job.duration`                               | `feature`                                                        |
| `zolvery.flag.mode`                                  | `flag`. 0 is off, 1 some accounts, 2 everyone                    |
| `zolvery.flag.requests`, `.duration`                 | `flag`, `state`, and `outcome`, only while a flag is on for some |
| `zolvery.server.*`                                   | Memory, heap, CPU, event loop use, sockets, requests in flight   |
| `zolvery.telemetry.dropped`                          | Spans dropped at the limit                                       |
| `zolvery.web.visits`, `.pages`, `.actions`, `.plays` | `route`, `area`, or `mode` and `event`                           |
| `zolvery.web.load.duration`, `.request.duration`     | `route` or `area`                                                |
| `zolvery.web.game.open`, `.move.duration`            | `mode`                                                           |
| `zolvery.web.request.failures`, `.errors`            | `area` and `outcome`, or `source`                                |

`feature` is the server folder that registered the route. `files` is game files and `site` is the app's own files and unknown addresses. Browser metrics also carry `zolvery.flags`, the client-visible flags on for every visitor.

Spans are named by route, such as `POST /api/matches/:id/moves`, with a `rules` step for each rules run. Logs are `server.started`, `server.error`, `server.overloaded`, and `flag.changed`. Each has `signal` and `value`, the number of times it happened in that minute, so a PostHog log alert can filter on `signal`.

Counters and histograms are deltas. In SQL, sum `value`. In PromQL use `sum_over_time` for counters.

## Privacy

- No identifiers, addresses, IP addresses, games, query strings, request bodies, or error text. Spans name the route as registered.
- Server totals have no platform or app version. Only requests from the website are traced.
- `UNMEASURED` leaves out widgets, consent, and the counts browsers report to stats.
- Browsers send totals only, without the analytics visitor id, and only inside the consent of website analytics. Turning that off drops what was gathered.
- `/privacy` describes this while it is on.

## Limits

`BUDGET.telemetry` holds them. The server exports once a minute and when it stops. One minute holds at most 100 series of a metric and 400 in all, 30 spans, and 10 log lines. Series past the limit fold into `other`. An export that fails is dropped and logged once.

A browser exports once a minute and when the page is hidden, at most 60 series each time and 100 times a day. Browser counts come from sampled visits by visitors who agreed, so compare them with each other.

# Telemetry over OTLP

- **Status**: accepted. Amends [0068](0068-release-flags.md), [voice control](2027-01-01-voice-control.md), and [website analytics](2027-01-01-website-analytics.md).
- **Date**: 2027-01-01

## Context

Operators had no view of how fast the server answers, how often it fails, how much memory it holds, or how a release or a flag rollout changes that. Voice totals covered one feature, and website analytics covers only visitors who agree.

## Decision

`zolvery/telemetry` is one small implementation for the server and browsers. Measurements are declared with fixed dimensions, summed in memory, and sent once a minute as OTLP/HTTP JSON. See [the README](../../apps/server/src/telemetry/README.md).

- It is off unless `ZOLVERY_TELEMETRY` is set, and reuses `POSTHOG_PROJECT_TOKEN`.
- It builds on the OTLP contract, validator, and id helpers of `@utdk/telemetry`, Aprovan's shared telemetry package.
- Metrics count everything on the server. Traces are sampled and capped. Logs are fixed signals with a count, the shape Aprovan's alerts read.
- Nothing identifies a player. Server totals don't tell platforms apart, and only website requests are traced. Widgets, consent, and device-reported stats are left out.
- Browser telemetry lives inside website analytics and its consent, and sends totals only.
- Voice totals stay events, because an alert watches them.

## Alternatives

- The OpenTelemetry SDK with automatic instrumentation: too heavy for a 200 MB server, and it records full addresses.
- The SDK in `@utdk/telemetry`: it sends a point for every measurement, has no sampling or limits, mixes concurrent traces, and copies error messages.
- `posthog.metrics` in the browser and another path on the server: two implementations, and `posthog-node` on the server.

## Consequences

- Per-route detail is in sampled traces. Metrics group by feature.
- PostHog's metrics are in alpha. If their retention passes 30 days, `/privacy` must change.
- A failed export loses that minute.

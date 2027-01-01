# OpenRouter request records in PostHog

- **Status**: accepted. Amends [0068](0068-release-flags.md) and [voice control](2027-01-01-voice-control.md).
- **Date**: 2027-01-01

## Context

OpenRouter's Broadcast setting can report each model request to PostHog. It covers voice control and AI help, which share a key. [Voice control](2027-01-01-voice-control.md) expected anonymous totals to be the only events about use.

## Decision

Broadcast may send PostHog one record per request, in Privacy Mode only. A record holds the time, model, provider, size, response time, status, and cost. It holds neither the request nor the answer, and nothing that identifies a player. `/privacy` always describes these records.

## Alternatives

- Excluding Zolvery's key from Broadcast: it needs no disclosure and gives up per-request cost and reliability data.
- Broadcasting full content: it would store what players say and write.

## Consequences

- Privacy Mode is an OpenRouter account setting that the code can't enforce. The zero data retention asked for in each request doesn't cover Broadcast.
- Requests to OpenRouter carry no user or session field.
- The privacy page promises no retention period for these records.

# 0017. Per-client limits and opaque rule failures

- **Status**: accepted
- **Date**: 2026-12-30

## Context

One small server runs every match on a single rules worker. Anyone can read public tables, and any signed-in player can start matches. Limits per account left anonymous traffic and stored moves unbounded, and errors thrown by rules reached players word for word.

## Decision

`core/limit.ts` holds the one rate limit and concurrency cap. `app.clientLimit()` and `app.clientGauge()` key them by `app.clientIp()`, with an IPv6 /64 as one client. The server applies them to every request and WebSocket except `/health`, and sign-in and guest sockets have tighter ones. They are off in development.

A view is worked out once per match, move, and seat. Games without `view` skip the rules worker when read.

Failures of the rules in a server match reach players as a generic message. Makers see the details through `onError`. `refuse()` remains the way to tell a player something.

Move logs have a size cap per match, and each player's ended matches have a cap on kept state. Past it the oldest state goes early. Results stay.

## Alternatives

- Limiting only at the reverse proxy: it can't tell sign-ins or guest sockets apart, and another host might omit it.
- Rejecting unused move arguments: games accept free-form input, so only size can be bounded.
- Refusing new matches past the storage cap: a busy player would be locked out.

## Consequences

- People behind one address share its limits, and a proxy that hides client addresses puts everyone under one.
- Limits live in memory and reset on restart.
- A shared match's state can go early when one of its players passes the cap.
- Result rows still accumulate.

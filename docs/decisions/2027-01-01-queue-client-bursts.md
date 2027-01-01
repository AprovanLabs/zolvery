# Brief bursts from one client wait in a queue

- **Status**: accepted. Extends [0017](0017-per-client-limits.md).
- **Date**: 2027-01-01

## Context

One client address may have 32 requests in flight, and the next one got an immediate 429. Scrolling `/games` asks for 30 to 40 icons at once. The burst clears in a fraction of a second, but a table opened during it could be refused, and the web client doesn't retry.

## Decision

Requests past a client's limit wait briefly for a slot. `slots()` in `core/limit.ts` now refuses work as soon as its time runs out, and gained a cap shared across clients and priority. and `slotsPerKey()` applies it per address. The bounds are in `BUDGET.client`:

- A client still runs 32 requests at once, and the server 64. Waiting requests take no slot.
- 8 of a client's 32 slots are kept for `/api/` calls. API calls also go ahead of the client's other waiting requests and take the place of one when the queue is full.
- Up to 48 requests wait per client and 64 in all, each for at most 2 seconds. Past either bound the answer is the same 429 with `Retry-After: 10`.
- Every request counts toward the 1500 a minute before it may wait. A request whose client disconnects leaves the queue without running. One admitted while the server is full gets 503.

## Alternatives

- A higher limit per client: one address could take more of the server's 64 slots.
- A separate allowance for icons: it covers one kind of burst and raises what one client may run.
- Retrying 429s in each client: every client would need it, and refused requests still cost a round trip.
- A queue long enough for the whole catalog: each waiting request holds one of the 200 connections, which WebSockets share.

## Consequences

- A client that holds its slots open learns of a refusal up to 2 seconds later, and can hold up to 80 connections for that time.
- Pages, files, and frames from one address run at most 24 at once.
- A server that is full overall still answers 503 at once.

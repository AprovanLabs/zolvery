# An operator's tool can read feedback

- **Status**: accepted. Amends [0041](0041-game-feedback.md).
- **Date**: 2027-01-02

## Context

[0041](0041-game-feedback.md) let only moderators read feedback, at `/moderation`, and nothing told anyone that feedback had arrived. An automated tool that sorts feedback needs to read it and to be woken. Giving it a moderator's session would hand it far more than that.

## Decision

- Operators may turn on a read-only API and an outbound webhook, each with its own settings and secret. Both are off by default. Unusable settings turn that part off with a warning, as for [report alerts](2026-12-31-report-alerts.md), so an optional integration can't keep the site down. See [the README](../../apps/server/src/triage/README.md).
- The API has routes of its own under `/api/triage/feedback`. One token from the environment opens them and nothing else. `app.identify` ignores it, as it does widget keys, so the token is never an actor. Like the billing webhook, these routes check a machine credential themselves because no person is behind it.
- Responses carry what moderators see except the sender. The query doesn't select the sender's columns.
- Pages run oldest first by id, and the last id is the cursor. Feedback is inserted under one guard and ids only grow, so a later id can't commit before an earlier one.
- The webhook carries only an event type and an id range. It waits briefly, then goes out at most once per gap, because receivers limit runs per hour.
- Delivery state lives in memory with a few bounded retries. The API is the source of truth, and a tool that keeps its cursor recovers anything missed.
- While the API is on, the feedback form and the privacy page say that an automated service reads feedback.

## Alternatives

- Accepting the token on the moderator routes: one mistake there would expose senders or allow deletion.
- A role in `can()`: the token would become an actor on every route.
- Sending the feedback in the webhook: content would reach the receiver's logs and outlive deletion.
- Reusing the pacing of report alerts: it retries without end and needs a table to remember what was sent.
- Tokens stored in the database and managed in the interface: more to build and guard for one reader.

## Consequences

- Rotating or revoking the token takes a restart.
- A restart drops a waiting webhook and forgets the gap, so one webhook may come early after a deploy.
- Restoring an older backup can reuse ids. A tool should reset its cursor afterwards.
- The operator is responsible for copies the tool keeps and for checking that this disclosure fits the service used.
- Widening feedback to maker games also widens what this tool reads.

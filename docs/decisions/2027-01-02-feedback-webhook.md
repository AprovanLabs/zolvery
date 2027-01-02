# New feedback can go to a webhook

- **Status**: accepted. Amends [0041](0041-game-feedback.md) and [0087](0087-stored-files-in-s3.md).
- **Date**: 2027-01-02

## Context

[0041](0041-game-feedback.md) let only moderators read feedback, at `/moderation`, and nothing told anyone that feedback had arrived. The operator wants an automated tool to sort new feedback as it comes in.

## Decision

- With `FEEDBACK_WEBHOOK_URL` and `FEEDBACK_WEBHOOK_SECRET` set, the server posts each new piece of feedback to that address. It is off by default, and unusable settings leave it off with a warning, as for [report alerts](2026-12-31-report-alerts.md). See [the README](../../apps/server/src/feedback/README.md#webhook).
- Each delivery is signed with HMAC-SHA256 over the raw body in `X-Hub-Signature-256`, the header GitHub webhooks use, so receivers built for those can check it. Unsigned deliveries are never sent.
- The body carries the feedback itself without the sender's id or name.
- A screenshot goes as a presigned S3 address good for an hour. This is the one exception to [0087](0087-stored-files-in-s3.md), where the server serves every file itself. `Blobs.link()` makes the address, and files on disk have none.
- Delivery runs in the background with a few retries and keeps what waits in memory. Each attempt rereads the row, so deleted feedback stays behind.
- While the webhook is on, the feedback form and the privacy page say that "an automated, secure internal service" receives feedback.

## Alternatives

- A read API with a token: another credential and more routes to guard. The operator chose delivery alone.
- Putting the image in the body: much larger requests, held in memory through retries.
- A durable outbox: needs a table, and the feedback remains available to moderators either way.

## Consequences

- A delivery lost to an outage or a restart isn't sent later, and earlier feedback isn't sent at all.
- Copies the receiver keeps are outside Zolvery's deletion and retention. The operator is responsible for them and for checking that the disclosure fits the service used.
- A presigned address works for whoever holds it until it expires, and shows the bucket name and access key id. With temporary AWS credentials it can expire sooner.
- Widening feedback to maker games also widens what the webhook sends.

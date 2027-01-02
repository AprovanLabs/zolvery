# Feedback

Players send feedback about first-party games, with an optional screenshot, and moderators read it. An operator can also let an automated tool read it through [feedback triage](../triage/README.md). See [decision 0041](../../../../docs/decisions/0041-game-feedback.md).

- `POST /api/games/:slug/feedback` takes feedback. `GET /api/feedback`, `GET /api/feedback/:id/shot`, and `POST /api/feedback/:id/delete` are for moderators.
- `BUDGET.feedback` holds the limits. The daily limits are checked again in the guarded transaction that stores the feedback, so requests at the same moment can't pass them.
- Feedback past `FEEDBACK.keepDays`, or beyond what is kept, goes in batches. `BUDGET.feedback.kept` keeps the whole table small enough that deleting a sender's or a game's feedback fits in one transaction.
- Screenshots live in the `feedback` storage folder through `keptBlobs()` in `core/uploads.ts`.
- `FEEDBACK_INBOX` in `service.ts` lets other features read feedback without its sender and hear the id of each new piece once committed.

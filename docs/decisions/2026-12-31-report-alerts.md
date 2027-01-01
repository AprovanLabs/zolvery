# New reports send an email

- **Status**: accepted
- **Date**: 2026-12-31

## Context

Reports waited at `/moderation` until someone looked. App review expects reports of objectionable content to be handled promptly, and nobody should have to poll the page for that.

## Decision

- The server can send email through Amazon SES, from the identity that `provision.ts --ses` prepares for sign-in codes and with the AWS key it already uses for storage. `ZOLVERY_MAIL_FROM` turns it on and the region comes from `COGNITO_POOL_ID`. It is off by default, and incomplete settings turn it off with a warning, so losing the AWS key in a move to local storage can't stop the server.
- Moderation emails `ZOLVERY_REPORT_EMAIL` and nothing else, so a public contact never starts receiving alerts unasked and the IAM policy can name one recipient. The first report after a quiet hour goes out at once. Later ones are gathered into one email an hour after the last.
- An email holds counts by kind and reason and a link to `/moderation`. Names, notes, and reported content stay on the site.
- One row remembers the newest report covered and when the last email went, so a restart neither drops reports nor sends early.

## Alternatives

- Push notifications to moderators: they reach only devices where a moderator turned them on.
- A daily digest: too slow during review.
- The full report in the email: players' notes and names would outlive their accounts in a mailbox, and anyone could put text in front of the operator.
- An SMTP library or another mail provider: a second sender to set up beside SES.

## Consequences

- The server's IAM user needs `ses:SendEmail`. Until it has that, failures are logged and retried with a wait that doubles from five minutes to an hour.
- At most 24 emails go out a day.

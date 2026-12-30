# 0021. Terms accepted before sharing

- **Status**: proposed
- **Date**: 2026-12-30

## Context

Google Play requires players to accept terms that define and prohibit objectionable content before they post, and wants an in-app way to flag offensive AI output. Players share display names, results, entries, votes, and games through many routes.

## Decision

`can()` enforces acceptance. `SHARING` lists the actions that put something in front of other players. An actor who hasn't accepted `TERMS_VERSION` carries `actor.terms`, and `can()` refuses those actions. The player row keeps the last version accepted and when.

A refusal for want of terms carries `code: 'terms'`. The web client answers it in one place by showing the terms and resending the request once the player accepts. Controls that start such an action ask `offered()`, so they stay visible.

The text and its version live together in the shared kit, and a test fails when the text changes without a new version.

An AI suggestion is one more kind of report target. Because suggestions live briefly in memory, the report keeps a copy of the request and the model's answer.

## Alternatives

- Checking in each route: easy to forget when a route is added.
- Blocking the whole app until the player accepts: it would also stand in the way of practice, reporting, and deleting an account.
- Sending the suggestion's text from the browser: the copy could differ from what the model wrote.

## Consequences

- A new action that shares content must be added to `SHARING`.
- Raising `TERMS_VERSION` asks everyone again. Until they accept, players can't move in matches under way, though they can leave or forfeit.
- API tokens can't accept terms. The maker accepts them in the app.
- Reported suggestions can't be hidden, since only one maker saw them. Moderators review and close them.

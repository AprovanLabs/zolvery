# Entry screening

Checks the text of entries on vote boards before other players see it. See [the decision](../../../../docs/decisions/2027-01-01-entry-screening.md). Types and the verdict rules are in `packages/kit/src/platform/screening.ts`.

## Turning it on

The [flag](../flags/README.md) `zolvery-screening` releases it. It is off until someone enables it in PostHog, and the server refuses to turn it on without a key. `ZOLVERY_SCREENING_KEY` is used when set, otherwise `OPENROUTER_API_KEY`. Give a separate key its own credit limit and keep OpenRouter's Broadcast in Privacy Mode, as for [voice control](../voice/README.md#monitoring).

On for some accounts, it screens only their entries. On for everyone, it screens all of them and lets moderators relist [held games](../publish/README.md#use-it-from-another-feature).

## How it works

- `SCREENING` in `core/app.ts` offers the `Screening` service described in `core/ranking.ts`. Look it up with `app.services.find()`.
- `BOARDS.screening` (`boards/screening.ts`) chooses what to check. `matches` calls `check()` before saving a finished match, so the mover's entry can be refused. `BOARDS.record()` stores any entry that arrives without a verdict as waiting.
- `needsScreening()` covers first-party games with `free` words and every game without a declaration, makers' included. On boards without a `style` all text and field names are read. On the others, text in an undeclared game's `secret` is read too.
- `judge.ts` asks the models in turn, remembers recent verdicts, and rests a model that keeps failing. `judgeScores()` applies that model's thresholds from `models.ts`.
- A refused move isn't applied. Where refusing isn't possible, the entry is held.
- `board_screening` (`boards/screened.ts`) has a row for each entry that waits, is held, or was decided on. Waiting and held are values of `board_entries.hidden`.

## Models

`microsoft/microsoft-decision-1.1`, then `typesafe/jev-1.16`, through `assist/decisions.ts`. Requests ask for zero data retention and no data collection. Each sends the entry's text, the game's name and description, and the prompt. Measure again before changing the questions or thresholds. Keep harmful examples out of this repository.

In development, `ZOLVERY_FLAGS=zolvery-screening ZOLVERY_AI_FAKE=1 pnpm dev` uses a stand-in. "grumble" holds an entry, "snark" refuses it, "forlorn" holds it urgently, and "outage" fails the call.

## Failures

An entry without a verdict stays hidden and is tried again every 30 seconds. That happens when both models fail, too many calls are under way, or the day's budget is spent. A model that declines the input or leaves out a score holds the entry for a moderator.

## Moderation

`apps/web/src/screening` puts held entries above the rest of `/moderation/entries` and the budget on `/moderation/settings`.

- `GET /api/screening` lists held entries, urgent ones first, then those closing soonest.
- `POST /api/screening/:id` takes `{ action }`: `allow`, `remove`, or `undo`.
- `GET /api/screening/budget` and `POST` with `{ cap }` show spending and totals and set the daily cap.

[Email alerts](../moderation/README.md#email-alerts) use the topics `screening-urgent`, `screening`, and `screening-stalled`. The last fires at most once a day, when the budget is spent or an entry has waited 15 minutes.

## Limits and records

`BUDGET.screening` holds the limits. All checks share $1 a day, which moderators can set between $0 and $50. One account gets 100 checks a day and five refusals, after which its entries are held.

`screening_tally` and `screening_cap` come from `createTally()`. `screening_counts` holds anonymous daily totals. Decisions are deleted after 90 days, and with the entry when it is withdrawn or its author's account is deleted. Text is never logged.

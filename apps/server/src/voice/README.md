# Voice control

Decides which move a spoken command means. The browser builds the list of choices from what its player sees and plays the chosen move itself. This feature runs no rules, reads no match, and never receives audio. See [the controls](../../../web/src/voice/README.md) and [the decision](../../../../docs/decisions/2027-01-01-voice-control.md).

## Turning it on

The [flag](../flags/README.md) `zolvery-voice` releases it. It is off until someone enables it in PostHog, and the server refuses to turn it on without a model. `OPENROUTER_API_KEY` is enough. The other settings in [hosting](../../../../deploy/README.md#settings) are optional.

`zolvery-voice-navigation` adds [voice navigation](../../../web/src/voice/README.md#around-the-app) for players who have `zolvery-voice`, on the website alone unless its rule names [other platforms](../flags/README.md#platforms).

## API

- `GET /api/voice` says whether the caller has voice on, who reads commands, and how many the caller has left today. With `?game=<slug>` it also says whether that game has a mini view or widget to describe its moves.
- `POST /api/voice` takes `{ account, on }` and keeps that choice for every game and device. `voice_on` holds one row for each account that has it on, removed with the account.
- `POST /api/voice/decide` takes `{ game, reader, heard, situation?, choices }` and answers `{ kind: 'go', pick }`, `{ kind: 'ask', options }`, or `{ kind: 'miss' }`. A miss carries `aside: true` when the model is sure the words choose nothing. The server fills in the game's name and rules. It answers 409 and sends nothing when `reader` isn't the one in use, so a page opened before a change of provider asks its player again. With `game: null` the command moves around the app. It takes at most 30 choices and shares every limit below.
- `GET /api/voice/budget` and `POST` with `{ cap }` let moderators watch and cap spending on `/moderation/settings`.

The first three answer 404 while the flag is off for the caller. `game.voice` in `can()` admits accounts in good standing, in first-party games. While paid plans are on, [plan settings](../billing/README.md#plan-settings) may keep `voice.play` or `voice.navigate` for a paid plan and set each plan's `voice.commands` a day. A saved choice to have voice on is kept while the plan lacks it.

## Models

`zolvery/voice` holds the interface. A `DecisionModel` scores each choice and `gate()` turns the scores into a decision, on the server or on a device.

- `models.ts` calls OpenRouter's decisions API with `typesafe/jev-1.16`. Requests ask for zero data retention and no data collection. `ZOLVERY_VOICE_MODEL` and `ZOLVERY_VOICE_PRICE` choose another model. Players may be 13, so check that its provider's terms allow minors before adding one to `KNOWN` ([decision](../../../../docs/decisions/2027-01-02-voice-jev.md)).
- `ZOLVERY_VOICE_URL` points at a self-hosted server that takes the same `{ model, state, questions }` and answers `{ answers }`. Its calls count as free.
- In development `ZOLVERY_AI_FAKE=1` matches shared words. Use it with `ZOLVERY_FLAGS=zolvery-voice`.

## Limits

`BUDGET.voice` bounds commands per account each minute and day, changes to the setting, commands per address, and calls under way. All players share a daily ceiling of $5, which moderators can set between $0 and $100. `createTally()` in `core/ledger.ts` counts in memory and saves one row per account and day every 30 seconds, so a crash can lose that much. Rows last 90 days and go with the account.

## Monitoring

Spending is always on `/moderation/settings`. With `POSTHOG_PROJECT_TOKEN`, `totals.ts` also sends PostHog one `zolvery voice usage` event every five minutes in which there was use. It holds counts and dollars across all players under the fixed id `zolvery-server`, with no person profile. Sum `commands` and `spend_usd` over time. The `today_` properties are running totals.

What players say is never stored or logged.

OpenRouter's Broadcast setting may also send PostHog one `$ai_generation` event for each request made with the key, for voice and [AI help](../assist/README.md) alike. Keep Broadcast in Privacy Mode, which leaves out the request and the answer and sends only the time, model, provider, token counts, response time, status, and cost. The zero data retention each request asks for doesn't govern Broadcast. If voice gets a key of its own, check that key's setting too. Never add a `user` or session field to these requests. `/privacy` describes the records under New features (`apps/web/src/flags/index.tsx`). See the [decision](../../../../docs/decisions/2027-01-01-openrouter-request-records.md).

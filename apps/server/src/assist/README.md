# AI help

A maker describes a change in the editor. A model proposes edits, the server runs the publish checks on them, and the maker reviews the difference before accepting it into the draft. AI help never changes or publishes a draft itself.

## Turn it on

Set `OPENROUTER_API_KEY`. Without it the feature is off and the editor hides it. `ZOLVERY_AI_MODEL` and `ZOLVERY_AI_PRICE` are optional and described in [hosting](../../../../deploy/README.md#settings). In development, `ZOLVERY_AI_FAKE=1` uses a stand-in that renames the game.

## Choosing a model

The default, `anthropic/claude-sonnet-5.6`, built the most finished games in testing, for about $0.10 each. Set `ZOLVERY_AI_MODEL` to spend less:

| Model                        | Cost of a new game                                           | Tradeoff                                        |
| ---------------------------- | ------------------------------------------------------------ | ----------------------------------------------- |
| `google/gemini-helium`       | about $0.06                                                  | Close in looks, needs repairs more often        |
| `openai/gpt-6.1-terra`       | about $0.03, or $0.01 soon after another request | Reliable and quick, with plainer, thinner games |
| `anthropic/claude-haiku-5.5` | about $0.01                                                  | Slower and plainer                              |
| `openai/gpt-6-luna`          | about $0.005                                                 | Rougher games and more mistakes in the rules    |

`TUNED` in `openrouter.ts` gives some models more thought or a longer answer. OpenAI models cache the prompt on their own, so reservations for them allow for the higher price of storing it.

## Budget

All makers share one budget of at most $2 per platform day (`AI_DAILY_CAP`), which starts at midnight UTC+9. Moderators see today's spending at `/moderation` and can lower the cap. A cap of $0 pauses AI help. One maker may spend up to half of that day's cap (`AI_MAKER_SHARE`). A maker who has spent nothing that day may make one call even when it alone passes their share.

- Before each call, `ledger.ts` reserves the most that call can cost in SQLite, in one transaction. A call that doesn't fit the cap or the maker's share is refused.
- Afterward the reported cost replaces the reservation. A call that was stopped, timed out, was cut off by a restart, or reported no cost is charged in full.
- The OpenRouter provider sends `max_price`, so no endpoint dearer than the reserved price answers, and `data_collection: 'deny'`.
- Entries are kept for 90 days.
- [Generated dailies](../generate/README.md) reuses the ledger and provider with a budget of its own.

## Proposals

The model sees the request, up to 48 KB of the game's source, and `dist/assist.md`. The build writes that file from the [maker's guide](../../../../packages/kit/src/maker/guide.md), an example game, the CSS tokens, and everything the kit exports, so a new export reaches the model with its doc comment. An untouched starter is pointed out, and the model then writes a whole game with rules, an icon, and a test. It answers with edit blocks, and the server forgives slightly mistyped markers and forgotten kit imports. If the blocks can't be applied or fail the checks, it gets one chance to repair them, reserved separately.

Requests run as jobs that the editor polls. Jobs live in memory: one per maker, three at once, and twelve finished ones for 15 minutes. `ASSIST_LIMITS` in `index.ts` holds the limits.

Makers can report an offensive suggestion through [moderation](../moderation/README.md), which reads it from the `SUGGESTIONS` service. The editor offers this through the `assist.suggestion` slot and discards the suggestion afterward.

## Another provider

Implement `ModelProvider` in `provider.ts`. `quote` must bound what `complete` can cost. Throw `ModelError` only when the cost of a failure is known. Tests pass one to `assistFeature(provider)`.

## API

Types are in `packages/kit/src/platform/assist.ts`.

- `GET /api/assist`, `POST /api/assist/games/:id`
- `GET /api/assist/jobs/:job`, `POST /api/assist/jobs/:job/cancel`
- `GET` and `POST /api/assist/budget` (moderators)

`apps/web/src/assist` fills the `editor.assist` and `moderation.section` slots.

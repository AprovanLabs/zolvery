# AI help

People describe a game on **My games** and a model builds it. In the editor's **Design** pane they ask for changes. The server runs the publish checks on every answer. A new game goes straight into a draft of its own. A change is a proposal the maker plays before keeping or discarding it. Each new game gets an icon drawn in a step of its own, which the maker can redraw. AI help never publishes.

## Turn it on

Set `OPENROUTER_API_KEY`. Without it the feature is off, the editor opens on the code, and moderators see a note on `/make`. The optional settings are described in [hosting](../../../../deploy/README.md#settings). In development, `ZOLVERY_AI_FAKE=1` uses a stand-in that builds a sample game, renames existing ones, and draws simple icons.

## Who can use it

`can(actor, 'ai.use')` decides. Who pays depends on the account:

| Account                            | Pays from                    |
| ---------------------------------- | ---------------------------- |
| Moderator                          | The shared budget, all of it |
| Zolvery Max subscriber, billing on | Their own credits            |
| Invited maker                      | Half of the shared budget    |

Moderators and subscribers who weren't invited as makers keep private drafts (`draft.create`, `draft.edit`) and can't publish or share them. While [billing](../billing/README.md) is off for an account, its plan gives no access.

## Choosing a model

There are two tiers. `best` builds new games and handles long requests. `standard` handles shorter changes. The maker can pick either for any request.

| Tier       | Default                       | New game    | Change       |
| ---------- | ----------------------------- | ----------- | ------------ |
| `best`     | `anthropic/claude-sonnet-5.6` | about $0.11 | about $0.08  |
| `standard` | `openai/gpt-6.1-terra`        | about $0.03 | about $0.025 |

Setting `ZOLVERY_AI_MODEL` alone uses that one model for everything. `ZOLVERY_AI_STANDARD_MODEL` sets the other tier and `ZOLVERY_AI_ICON_MODEL` the model for [icons](#icons).

| Model                        | Cost of a new game                               | Tradeoff                                        |
| ---------------------------- | ------------------------------------------------ | ----------------------------------------------- |
| `openai/gpt-6.1-terra`       | about $0.03, or $0.01 soon after another request | Reliable and quick, with plainer, thinner games |
| `anthropic/claude-haiku-5.5` | about $0.01                                      | Slower and plainer                              |
| `openai/gpt-6-luna`          | about $0.005                                     | Rougher games and more mistakes in the rules    |

Only models from Anthropic and OpenAI are accepted. Players may be 13, and some providers, Google among them, bar services open to people under 18. Add a provider to `ALLOWED` in `openrouter.ts` only after checking its terms.

`TUNED` in `openrouter.ts` gives some models more thought or a longer answer. OpenAI models cache the prompt on their own, so reservations for them allow for the higher price of storing it.

## Budget

Moderators and invited makers share one budget per platform day, which starts at midnight UTC+9. It is $2 (`AI_DAILY_CAP`) unless `ZOLVERY_AI_BUDGET` sets up to $50. Moderators see today's spending at `/moderation/settings` and can lower the cap. A cap of $0 pauses this budget. One maker may spend up to half of that day's cap (`AI_MAKER_SHARE`). A maker who has spent nothing that day may make one call even when it alone passes their share.

- Before each call, `core/ledger.ts` reserves an upper bound on that call's cost in the database, in one transaction. `budget.ts` sets this budget's rules. A call that doesn't fit the cap or the maker's share is refused. Reservations take a guard for the ledger, so two made at once can't both pass the cap.
- Afterward the reported cost replaces the reservation. A call that was stopped, timed out, was cut off by a restart, or reported no cost is charged in full.
- When the database can't record a cost, the ledger tries again, then logs the call and its cost. The reservation keeps counting, and the ledger reserves nothing more until it has written that cost. After a restart the call is charged in full.
- The OpenRouter provider sends `max_price`, so no endpoint dearer than the reserved price answers, and `data_collection: 'deny'`.
- OpenRouter sometimes turns a call away for a while: when the requests in progress on the whole account fill its in-flight budget (402 with `openrouter_in_flight_budget`), or at a rate limit (429). `metered` waits as long as `Retry-After` asks, or with growing backoff, and tries again under the same reservation. Only refusals that cost nothing are repeated. `BUDGET.modelRetry` bounds the tries and the total wait, which doesn't count against `callMs`. After that the maker hears that the service is busy.
- Failed calls log OpenRouter's status, message, and reason codes. `ModelError.reason` keeps the code.
- Entries are kept for 90 days. Older ones are deleted in batches once a day, before a reservation.
- [Generated dailies](../generate/README.md) reuses the ledger and provider with a budget of its own.

## Credits

`ZOLVERY_AI_PAID_KEY`, a second OpenRouter key, puts Max on sale through `billing(app).provide`. Stripe also needs `max-month` and `max-year` in `STRIPE_PRICES`.

- One credit is half a cent of model use. `ai.credits` and `ai.daily` in the [plan settings](../billing/README.md#plan-settings) give Max 500 a month and allow 150 a day by default, and may give Pro credits too. `ai.drafts` bounds the games a subscriber without an invitation keeps. A changed monthly amount applies from the next grant. Months count from the account's first use, and unused credits expire.
- `credits.ts` keeps an append-only list of grants, spending, refunds, and expiry. The balance is their sum. Every entry for an account is written under one guard, so a month is granted once and concurrent charges and refunds stay within their limits. A charge is written in the same transaction that settles its call in the shared ledger.
- A request starts when the balance covers its typical cost. That estimate stays on the server, and makers see only the credits they have left and what finished requests used. Beside the balance, the `plan.link` slot offers an upgrade or leads to the plan. It is charged what it cost, never past the balance or the day's limit.
- Failures on Zolvery's side and of the provider are refunded. So are five unusable answers a day. A stopped request is charged.
- Subscribers confirm once that they are 18 or older.
- The `PAID_AI` service lets other features spend the same credits through the same key and model. [Generated dailies](../generate/README.md#makers-games) uses it for makers' games.
- A separate ledger caps what all subscribers cost in a day: twice their even share of a month's credits, between $5 and $100, or `ZOLVERY_AI_PAID_BUDGET`. At most three of the four requests in progress may be paid ones.

## Requests

The model sees the request, the last four requests about that game, up to 96 KB of its source, and part of `dist/assist.md`. The build writes that file from the [maker's guide](../../../../packages/kit/src/maker/guide.md), an example game, the CSS tokens, and everything the kit exports, so a new export reaches the model with its doc comment. `packages/kit/src/maker/topics.ts` sorts specialized parts, such as cards or hidden roles, into topics. A request gets the core and the topics its words or the game's imports call for. A topic can also take single members of a shared type, such as `GameDef.carryOn`, and a hand-written reference, as `mini.txt` is for mini mode. A kit module in no topic goes to every request.

An untouched starter is pointed out, and the model then writes a whole game with rules and a test. It answers with edit blocks, and the server forgives slightly mistyped markers and forgotten kit imports. If the blocks can't be applied or fail the checks, it gets one chance to repair them, reserved separately. If a new game still fails only because of its `mini.ts` or `summary.ts`, that file is left out and the maker is told.

`defaults.ts` adds what the model needn't write. A new game whose view shows a field of its state in `<Seats scores>` gets a `summary.ts` with those scores. The model doesn't see that file, and each later change rewrites it. A new game its owner may publish also gets a guessed [listing](../discovery/README.md), stored as a proposal for review.

Requests run as jobs that the page polls, one per account and four at once. `jobs.ts` keeps each account's ten latest about games, and ten about icons, for 14 days. The `arrival` and `icon` columns of `assist_jobs` record the order requests were stored in and which are about icons. A request takes its place before anything is reserved and holds it until its result is stored. A follow-up sent with `from` builds on an open proposal and replaces it. `BUDGET.assist` holds the limits.

Makers can report an offensive suggestion through [moderation](../moderation/README.md), which reads it from the `SUGGESTIONS` service. The editor offers this through the `assist.suggestion` slot and discards the suggestion afterward.

## Icons

Once a new game passes its checks, a second call draws its icon as SVG. The model for games neither sees nor writes `icon.svg`. `icon.ts` holds the prompt, with six built-in icons as examples of the house style. It sends the game's name, its description, and one accent color chosen from the color of the game's board or, without one, from its name. If drawing fails, takes over 45 seconds, or is skipped, the game is kept without an icon. A restart during that step keeps the game too.

`svg.ts` rebuilds every answer from a short list of SVG shapes and attributes, so scripts, links, styles, and text never reach a browser. Every color becomes black, white, or the one accent. An unusable answer gets one more try.

Makers redraw an icon from the row at the top of the **Design** pane. That is an ordinary request with `icon: true`, so the budget, credits, refunds, reports, follow-ups, and keeping or discarding work as for any change. A prompt edits the current icon and keeps its accent unless it names a color. An empty prompt asks for a new icon. Icons aren't part of the rules, so these requests skip the publish checks and leave open proposals about the game alone. An uploaded `icon.png` or `icon.webp` can't be edited, so the maker is offered a new drawing that replaces it.

A new game's icon is charged with the game, and starting a new game needs enough credits for both. If that step fails, only its own credits come back. Moderators see the drawn icon in a report.

Icons are drawn at medium effort with at most 4,000 output tokens. Unless `ZOLVERY_AI_ICON_MODEL` names another, the `standard` model draws them. Its default, `openai/gpt-6.1-terra`, draws one in about 8 seconds for $0.004 to $0.006, or 1 to 2 credits. `openai/gpt-6.2-sol` (about $0.006 to $0.008) and `anthropic/claude-sonnet-5.6` (about $0.011) draw as well and a little faster.

## Another provider

Implement `ModelProvider` in `provider.ts`. `quote` must bound what `complete` can cost. Throw `ModelError` only when the cost of a failure is known, with `retry` when a free refusal may pass. Tests pass one provider, or one for each tier and for icons, to `assistFeature`.

## API

Types are in `packages/kit/src/platform/assist.ts`.

- `GET /api/assist`, `POST /api/assist/adult`
- `POST /api/assist/games` builds a new game. `GET` and `POST /api/assist/games/:id` list and add requests about one, or about its icon with `icon: true`.
- `GET /api/assist/jobs/:job`, `POST /api/assist/jobs/:job/preview`, `/accept`, `/cancel`
- `GET` and `POST /api/assist/budget` (moderators)

`apps/web/src/assist` fills the `maker.start` and `editor.assist` slots, and provides `Feature.moderation`, `Feature.assists`, and `Feature.locked`.

# Generated dailies

A model or a game's own code writes daily content for official games ahead of time. The server checks it and stores it privately as a source of [daily content](../matches/README.md). Moderators can [ask for more](#puzzles-on-request) at any time. On any day without generated content, players get the game's built-in content. [Puzzle supply](../supply/README.md) uses the same storage for batches reviewed by moderators.

## Turn it on

These settings are for generation by a model. Generators written in code need none.

Set `ZOLVERY_GENERATE_BUDGET` to the dollars all games may spend per day, and give the server an OpenRouter key. `ZOLVERY_GENERATE_KEY` is used when set, otherwise `OPENROUTER_API_KEY`, which also turns on [AI help](../assist/README.md). Without a key or a budget generation by a model is off and loads no model generators. [Hosting](../../../../deploy/README.md#settings) lists the optional settings. In development, `ZOLVERY_AI_FAKE=1` with a budget answers each question with its `sample`.

## Schedule

At startup and every 15 minutes the server fills the coming days of each game, nearest day first and one at a time. It starts with tomorrow, so a day already under way never changes. It skips days that have content.

A rejected try is repeated at once, telling the model why. When the model service is briefly busy, the call is tried again as [AI help](../assist/README.md#budget) does. When it fails, the game waits an hour. After the last try the day falls back to built-in content. Tries are counted before they start, so a crash can't repeat one forever.

## Budget

Spending has its own ledger (`core/ledger.ts`), separate from AI help, with the same guarded reservation before each call. `ZOLVERY_GENERATE_BUDGET` caps all games at up to $10 a day, and each generator's `budget` caps its game. When a call doesn't fit, that game waits for the next day. Moderators can lower the cap at `/moderation/puzzles`, and $0 pauses generation.

## Checks

Each try must pass, in order:

1. The generator's own reading of the answer.
2. Size, no links or email addresses, no hidden characters, and no exact repeat of built-in content or of any other day of the game.
3. The generator's `check`.
4. The rules start a match in the sandbox, someone can move, and every view works. With `solve`, the bot must win.
5. A separate model call reviews the content against the terms of use and the generator's `criteria`.
6. The generator's `quiz`, if any, which another call answers without the solution.

With `approval` on the generator or `ZOLVERY_GENERATE_APPROVAL=1`, content then waits for a moderator.

## Moderation

`/moderation/puzzles` shows spending, each upcoming day, and the past week. Moderators can read, approve, withdraw, or regenerate an upcoming day. Content uploaded on a game's Daily content page takes the place of the generated content for that day, and removing the upload brings the generated content back.

A day under way keeps its content, so every player gets the same puzzle. Once the day has settled, a moderator can withdraw it from replays. That removes replays of the day already started, so the next one has built-in content.

## Past days

`ZOLVERY_BACKFILL_BUDGET` sets the dollars that may ever be spent generating days for the [archive](../archive/README.md#adding-past-days), up to $25. It needs generation on and is off by default. Moderators start a batch of up to 30 days under Add past days. A game may have 90 generated past days and one running batch.

Batches draw on a ledger of their own that never renews, through the same reservation before each call. A batch stops at its ceiling, $2 at most, and a game at $5. What was finished stays. A batch's total is written in the same transaction as each reservation and cost.

Upcoming days go first, and then one past day is made at a time with the same checks. A day is assigned only when its content passes, so failures leave no gaps. Three failed days in a row stop the batch. Moderators can stop a batch, page through its days, and approve them one by one or all at once.

## Puzzles on request

Under **Make more puzzles** at `/moderation/puzzles`, a moderator picks a game and how many puzzles to make. The page shows how many days each game has left, the progress and failures of each request, and the days it filled, which can be withdrawn one by one. Nothing starts a request automatically.

Requests run one at a time in the background and carry on after a restart. A game has one at a time. Each instance goes to the next free day after today, skipping days that have content or that anyone started, up to 400 days ahead. With `span: 'week'`, one instance fills a whole free week from Monday to Sunday. Three failures in a row stop a request, and what was finished stays.

A request uses the game's code generator, or else its model generator when that is on. Model requests draw on the daily budget and follow the usual checks and approval.

### Who pays

`GENERATE.request(requester, game, count)` starts a request. Its caller decides who may ask. `GENERATE.charge(charger)` sets who pays: a `Charger` in `charge.ts` returns a `Wallet` for each request, or null to refuse it. For code, `most` is held before each instance and settled by the CPU time used once it passes. By default code is free. Deleting an account removes its id from its requests.

### Add a code generator

Export `supply` from `scripts/puzzles/<slug>.ts`, written exactly as `export const supply =`. The type is `CodeGenerator` in `packages/kit/src/platform/generate.ts`, and every field is optional.

```ts
import type { CodeGenerator } from 'zolvery/platform';
import { fill } from './bank';

export const supply = {
  level: ['easy', 'easy', 'medium', 'medium', 'medium', 'hard', 'hard'],
} satisfies CodeGenerator;

await fill('<slug>', { make, same });
```

`{}` reuses the `make`, or the seeded `maker`, and `same` given to `fill`. Give `supply` its own `make` when a day holds something other than one line. It receives `day`, `level`, `random`, `seed`, `recent`, `builtIn`, and `draw`, which returns one fresh line. Generators may import `chance` and `deriveSeed` from `zolvery/runtime`.

The game needs built-in `daily.content`, a match each day, and a `setup` that accepts uploaded content. Each instance is proven in the rules sandbox by the moves `solve` returns, else by the solution a `stepPuzzle` or `sheetPuzzle` keeps in its state, else by the bot winning. Keep answers in the text with `storedAnswers`. `proof: 'finish'` accepts any ending, and `'start'` relies on `check`. Repeats of the shipped bank and of stored days are dropped. Instances that pass are scheduled without review.

The whole file runs in a worker on the server, where `fill` only records its arguments. Do no other work at the top level, and use no file system, network, or child processes. Move work only `pnpm puzzles` needs to `scripts/puzzles/<slug>-offline.ts`, which `pnpm puzzles <slug>` then runs.

One instance gets 10 seconds of CPU and 32 MB of heap. Aim for under a second. The worker rests as long as it works, and a request waits while the server is busy or short of memory. `BUDGET.requests` holds the limits.

`pnpm puzzles <slug> --supply [--count N]` tries a generator as the server runs it. The build tries one instance and bundles each generator that passes into `dist/makers`. One that fails is left out with a warning.

## Storage

Content lives in `generate_days`, keyed by game, series, and key (the day), and is kept indefinitely. It never enters a game's rules or source. This feature supplies it through `MATCHES.series.supply`, so today's match and [replays of past days](../archive/README.md) read the same content. `GENERATE.get(game, day)` from `service.ts` returns one day's record, including its content and model. List `generate` in `after` to use it.

Every change to a game's days checks the day and writes it in one transaction under `daysGuard`, the guard [adding past days](../archive/README.md#adding-past-days) also takes. Model calls and rules run outside it. When a game is dropped, `dropped.ts` records that in `generate_dropped` and deletes its days in batches after the commit. Startup or the next run finishes a cleanup that was cut off.

Content checked against another version of its game is tried again before it is served, even with generation off. Upcoming days are tried at startup, and one that fails is generated again, unless code or a reviewed batch made it. Such a day, and any current or past day that fails, falls back to built-in content and keeps its stored content in case a later version can play it.

## Add a model generator

Default-export a `Generator` from `games/<slug>.ts` in this folder. The type is in `packages/kit/src/platform/generate.ts`. The game needs built-in `daily.content` and can't be real time. The build checks each generator and bundles them into `dist/generators.mjs`. Generators run in the server process, so bound their loops and yield during long searches. `BUDGET.generate` in `core/config.ts` holds the limits.

Crossword is the example. The model picks a few anchor words, code fills a new grid from the game's word list, the model writes clues, and a blind solver must get most of them.

## API

Moderators only.

- `GET /api/generate`, `POST /api/generate/budget` with `{ cap }`
- `POST /api/generate/games/:slug/:day/approve`, `.../drop`, `.../retry`
- `GET /api/generate/requests`, `POST /api/generate/requests` with `{ game, count }`
- `GET /api/generate/batches/:id?before=YYYY-MM-DD`, `POST .../approve`, `.../stop`. `POST /api/games/:slug/backfill` starts a batch.

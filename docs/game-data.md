# Game size and game data

## Size limit

A game's compiled rules may be at most 384 KB, and so may its compiled view with its styles. `pnpm build` and the publish checks enforce this. The rules are parsed again on every move, so a smaller bundle is also a faster one. Keep small tables in the code and put bulky content, such as question banks, puzzle banks, and maps, in data files.

## Content limit

A first-party game in this repository holds at most 512 KB of content, counting everything in `data/` and the `.txt` and `.json` files its code imports. A unit test enforces this. The few games that were larger when the limit began may not grow; `scripts/content/limits.ts` lists them. Deliver further puzzles privately through [puzzle supply](../apps/server/src/supply/README.md).

## Data files

First-party games keep data in `games/<slug>/data/`. Each `.json` file is one chunk, named by its path without the extension:

| File                         | Key                | Use                                |
| ---------------------------- | ------------------ | ---------------------------------- |
| `data/europe.json`           | `europe`           | Any match                          |
| `data/maps/europe.json`      | `maps/europe`      | Any match, grouped one folder deep |
| `data/daily/2027-01-31.json` | `daily/2027-01-31` | Only the daily match of that day   |

Names use lowercase letters, digits, `-`, and `_`. A file holds any JSON except `null`, up to 128 KB. A game holds up to 4 MB in 2,000 files, and needs at least one file outside `daily/`. Code can't import these files.

## In the rules

Declare `data` on the game. When a match starts, the platform loads the files it names and passes them to every rule function as `ctx.content`.

```ts
export const game = defineGame({
  name: 'Quiz',
  daily: { optional: true, distinct: 200 },
  data: true,
  setup: ({ content }) => ({ questions: content, at: 0 }),
  moves: {
    /* ctx.content is here too */
  },
});
```

`data: true` loads the day's file in a daily match that has one. Otherwise it picks one undated file at random.

To choose, write a function. It gets `seats`, `settings`, `day`, `daily`, `random`, `keys` (the undated keys, sorted), and `today` (the key of this day's file in a daily match, or `null`).

```ts
// One file from the chosen topic.
data: ({ today, keys, settings, random }) =>
  today ?? random.pick(keys.filter((k) => k.startsWith(`${settings.topic}/`))),

// Three files. `ctx.content` is then a list of three values.
data: ({ keys, random }) => random.shuffle(keys).slice(0, 3),

// A fixed rotation with no repeats.
data: ({ daily, day, keys, random }) =>
  daily ? keys[dayNumber(day) % keys.length] : random.pick(keys),
```

- One match loads up to 8 files and 64 KB. The match keeps its own copy, so put about one match's worth in each file.
- `data` takes the place of `daily.content`. Leave that out.
- `ctx.content` is set in every match, so use `ctx.daily` to tell the daily match from practice.
- If some files are only for the view, choose with a function so `data: true` never picks one of them.
- The files are chosen once, at the start. Copy into `state` only what changes or what the view needs.
- Real-time games for several players can't use `data`.

## In the view

```tsx
const map = useData<RegionMap>(`maps/${state.region}`);
if (!map) return <div className="map" />; // null while loading
```

Use it for bulky things only the view draws. Keep the layout steady while it loads. If loading fails, the kit shows a notice with a **Try again** button. Pass `null` to load nothing.

## Tests

`play(game)` loads the game's data by itself, and `play(game, { content })` supplies other content. `gameData()` from `zolvery/test` returns every file by key. Call it inside a test. Tests may also import a single data file.

The build starts matches on several days, including dated ones, and with each choice of each setting.

## Keeping answers hidden

- Anyone can download undated files, and this repository is public.
- The app serves a dated file only once its day has begun.
- Picking with `random` hides which file a future day gets, because the daily seed is secret on the server. A rotation by `dayNumber` is predictable.
- For answers that must stay private, a moderator uploads content for a day at `/boards/<slug>/content`. Uploaded content replaces the loaded data for that day and never reaches players, so give it the same shape.
- `pnpm export-content` copies stored content out of a backup and publishes only a small sample of past days. See [exporting content](content-export.md).
- During play, `view` keeps answers out of what the server sends.

## Offline and elsewhere

Games saved on a device keep all their undated files, so practice works offline. Games made in the editor or with the command line can't have data files, and a game that has them can't be remixed.

[`games/table-for-three`](../games/table-for-three) loads puzzles in its rules, and [`games/crowflight`](../games/crowflight) loads maps in its view.

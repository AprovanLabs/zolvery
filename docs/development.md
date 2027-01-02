# Developing Zolvery

Notes for working in this repository. The [README](../README.md) has the quick start, and [`AGENTS.md`](../AGENTS.md) describes the layout and conventions.

## Commands and tests

`pnpm check` runs lint, types, tests, and the build. `pnpm start` serves the build on port 3700, and `pnpm e2e` runs the browser tests against it. Those tests start each player as one who knows every game's rules; `newcomers()` in `e2e/returning.ts` turns that off. They also hurry bots and animations, which only a development server allows; `defaultSpeed()` there restores the pace players get.

`pnpm ci:local` runs every job of the CI workflow, including every browser test, on one machine. Run it before a change lands on `main`. It needs Docker for the container test and a Postgres 16 database named by `ZOLVERY_TEST_POSTGRES` for `pnpm test:pg`, which runs every server test there. `--skip container` or `--skip postgres` leaves one out.

GitHub Actions runs the same jobs in the **Check** workflow on `main` once a night, at 09:23 UTC. Opening a pull request or pushing to `main` starts nothing. To check one commit there, push it to a branch under `ci/`, as in `git push origin HEAD:refs/heads/ci/<name>`, or run the workflow by hand. Delete that branch afterward.

`pnpm marketing` records gameplay and renders promo videos and images into `.data/marketing/`. It needs FFmpeg and runs outside `pnpm check` and the build. See [the toolkit](../marketing/README.md).

## Write a game

Create `games/<slug>/game.tsx`:

```tsx
import { Board, Button, defineGame, refuse, Seats, type ViewProps } from 'zolvery';

export const game = defineGame({
  name: 'Pig',
  seats: [2, 4],
  setup: ({ seats }) => ({ scores: Array<number>(seats).fill(0), turn: 0, pot: 0 }),
  turn: (s) => s.turn,
  moves: {
    roll(s, _, { random }) {
      const d = random.die();
      if (d > 1) {
        s.pot += d;
        return;
      }
      s.pot = 0;
      s.turn = (s.turn + 1) % s.scores.length;
    },
    hold(s) {
      if (!s.pot) refuse('Roll first');
      s.scores[s.turn] += s.pot;
      s.pot = 0;
      s.turn = (s.turn + 1) % s.scores.length;
    },
  },
  end: (s) => {
    const seat = s.scores.findIndex((n) => n >= 100);
    return seat < 0 ? null : { winners: [seat] };
  },
  bot: (s) => (s.pot >= 20 ? ['hold'] : ['roll']),
  boards: {
    wins: {
      title: 'Wins',
      period: 'week',
      keep: 'sum',
      forfeits: true,
      score: (_, f) => (f.won ? 1 : 0),
    },
  },
});

export default function View({ state, move, myTurn }: ViewProps<typeof game>) {
  return (
    <Board>
      <Seats scores={state.scores} />
      <p>Pot: {state.pot}</p>
      <Button primary disabled={!myTurn} onClick={() => move('roll')}>
        Roll
      </Button>
      <Button disabled={!myTurn} onClick={() => move('hold')}>
        Hold
      </Button>
    </Board>
  );
}
```

Only `name`, `setup`, `moves`, and the view are required. [`packages/kit/src/api.ts`](../packages/kit/src/api.ts) documents every option, including settings, hidden information, daily content (declare `content: 'authored'` when the author supplies it), voting boards, and real-time play.

Turn-based games for two or more players get [online tables](../apps/server/src/tables/README.md), where casual games can include bots and run directly between players' devices or on the server, and ranked games count on leaderboards. Set `teams: 2` to split seats into teams that players choose at the table ([decision 0098](decisions/0098-teams.md)), or `coop: true` when every seat wins or loses together, ending with `coopResult()` ([decision](decisions/2026-12-31-cooperative-games.md)). A real-time team game that always fields the same number a side declares `squad`, so setup explains computer teammates and lets players choose whether to switch into them ([decision](decisions/2027-01-01-squads.md)). For people in one room sharing a device, declare `group: { players: [2, 8] }` or use `partyGame`. The platform then asks who is playing and lists the game as in person ([decision](decisions/2026-12-31-in-person-groups.md)). Set `onlineOnly: true` to offer a game only at those tables. Players and their plans decide where casual matches run, for every game alike ([decision](decisions/2026-12-31-one-rule-for-where-tables-run.md)). Set `forfeits: true` on a board that should count matches a player gave up. The rules dialog explains this for every game, so `rules.md` needn't. In a board's `when`, check `daily`, `humans`, and `seats` first, so ranked play is offered only where the board can be reached.

Rules are synchronous and deterministic. Change `state` in place or return a new one, check every argument, and take all chance from `ctx.random`. `Date`, promises, and `Math.random` are unavailable. Import data from `.json` or `.txt` files in the game's folder. Compiled rules and the compiled view may each be 384 KB. Rules carry only the kit names the code writes out, also through `import * as kit` ([decision](decisions/2027-01-01-kit-names-a-game-mentions.md)). First-party games keep bulky content in [data files](game-data.md) that load when a match needs them.

A folder may also hold `rules.md`, which opens before a player's first match and from the Rules button, an `icon.svg` or `icon.png`, styles, assets, and a `game.test.ts` that uses `play()` from `zolvery/test`. A `summary.ts` adds scores and a board to [link previews](../apps/server/src/previews/README.md), and can make the game playable as a [home screen widget](widgets.md). A `mini.ts` makes it playable in [mini mode](mini-mode.md) and by [voice](../apps/web/src/voice/README.md). Every new turn-based game is expected to have one, or a one-line reason in its pull request for having none. An optional `listing.json` gives its category, tags, and length for browsing ([how to tag a game](game-tags.md)), and `formerly` lists earlier folder names after a rename; see [discovery](../apps/server/src/discovery/README.md). Its `app` field [admits the game to the phone apps](app-contract.md#admitting-a-game), and games people share must declare [`playerContent`](game-tags.md#player-content) there. [`games/tic-tac-toe`](../games/tic-tac-toe) is a complete example. Follow [`DESIGN.md`](../DESIGN.md) for the look. The [maker's guide](../packages/kit/src/maker/guide.md) has recipes for common kinds of games.

Treat every file in a game's folder as public. Players can download rules, and other makers can remix the source. `view` hides state during a match, but it can't hide data written into the code. Put private data, such as a secret answer, in daily content that you upload for each day. Declare `daily: { content: 'authored' }` to require it. Keep secrets out of `Result.label` too, since results can appear in public histories and players can share them.

Tests run in the sandbox when a game is published, and `pnpm build` runs the same checks on every game in `games/`. They may import `vitest`, `zolvery`, `zolvery/test`, and `zolvery/runtime`, and use the common matchers. Mocks and timers aren't available. A test build carries only the kit declarations the test reaches, and the code behind `m.mini()` and `m.widget()` only when the code writes those names out ([decision](decisions/2027-01-01-test-builds-take-reached-declarations.md)).

The build holds every game to the server's budget: about 20 seconds for all its checks, and as much work for one test as for one move. It measures that work in sandbox fuel, so the result is the same on every machine. Keep each test to a match or two, and let cheaper bots finish long ones. Put tests that play many matches or sweep all of a game's content in `scripts/game-tests/<slug>.test.ts`, where `pnpm test` runs them natively. Self-play opens with hard bots and moves to medium, then easy ones as a match grows costly. See the [decision](decisions/2027-01-01-fair-check-budget.md).

Puzzles and maps that take long to make or test are made ahead of time. `pnpm puzzles <slug>` runs `scripts/puzzles/<slug>.ts`, `--count N` tries a few, and `--yes` writes the result. In that script, `fill` from `bank.ts` writes `puzzles.txt`. `vet` keeps maps that play well and writes `maps.txt`: `vet(slug, { make, trial: botTrial(game, { setup }), keep: [0.4, 0.6] })` has the game's bots play each candidate and keeps those where the first seat wins about half the time. `groups` fills one set per player count or level. The game reads the file with `puzzleBank` or splits it into lines.

Write a new generator as `puzzleMaker((level, random) => ...)` in a file of its own, free of Node and the DOM, and pass it as `fill(slug, { maker, same })`. Puzzles are then made in several processes, each from its own seed, and a server can call the same function. `explorePuzzle`, `solvePuzzle`, `beamSearch`, `trialWins`, and `setbacks` search and grade puzzles solved move by move. `pushBoard` holds the rules of a block pushing puzzle.

For arcade games, declare `realtime` and call `useRealtime` in the view. The server replays the inputs to score a run for one player. With two to six seats and a `realtime.bot`, everyone plays at once against bots or friends, in casual matches that run on players' devices. See [real-time games](../apps/server/src/replay/README.md) and the examples [`games/pinball`](../games/pinball) and [`games/hockey`](../games/hockey).

Games play [tabletop sounds](sound.md) by themselves. For more, pick from the shared catalog with `useSound` or `playSound`.

## Make a game in the editor

Invited makers open **My games** to start from a template, or choose **Remix** on any game. The editor previews each change, steps through moves, and runs the publish checks: the game builds and starts, its tests pass, and bots finish a match. Every publish is a numbered version you can return to. A published game is private: you invite players with a link, and they can join with an account or as guests. **Submit for review** asks a moderator to list it in the public catalog, after stricter checks of its rules and layout. [Publishing](../apps/server/src/publish/README.md) and [review](../apps/server/src/review/README.md) describe the API.

With an `OPENROUTER_API_KEY`, [AI help](../apps/server/src/assist/README.md) builds a game from a description on **My games** and changes it on request. Moderators and invited makers can use it, and so can Zolvery Max subscribers once `ZOLVERY_AI_PAID_KEY` is set and paid plans are on. [Generated dailies](../apps/server/src/generate/README.md) has a model write daily puzzles on request, for official games when `ZOLVERY_GENERATE_BUDGET` is set and for makers' games with their credits, and makes more on a moderator's request with [a game's own generator](../apps/server/src/generate/README.md#add-a-code-generator), and [puzzle supply](../apps/server/src/supply/README.md) schedules batches that moderators review, such as those drafted from the [fact bank](../scripts/puzzles/facts/README.md). [Stats](../apps/server/src/stats/README.md) show how each published game is doing.

## How it works

The compiler splits each game into a rules program and a view. It drops rules the view never reads to save bytes, which is no protection for secrets. Rules run in a [deterministic sandbox](https://github.com/AprovanLabs/aprovan/tree/main/packages/rules-sandbox) in a worker, which keeps compiled rules between runs ([decision](decisions/2027-01-01-rules-bytecode-cache.md)). The view runs in an isolated iframe with no network access, and the only things it can send are moves, requests for its game's data files, the names of sounds to play, the inputs of a real-time run, and the messages and result of a real-time match for several players.

The site installs as an app and [plays saved games offline](../apps/web/pwa/README.md). [`apps/android`](../apps/android/README.md) wraps it for Android, and every push to `main` builds a [test APK](../apps/android/README.md#install-a-test-build). [`apps/ios`](../apps/ios/README.md) is the iPhone app and its iMessage extension.

## Serve it

`pnpm build` writes everything to `dist/`, including an esbuild binary for the platform it ran on. Start it with `MALLOC_ARENA_MAX=2 node --max-old-space-size=96 --max-semi-space-size=4 dist/server.mjs`. `GET /health` reports readiness, and [telemetry](../apps/server/src/telemetry/README.md) can report use, speed, and errors over OTLP. [Matches and leaderboards](../apps/server/src/matches/README.md) describes ranked play, and [moderation](../apps/server/src/moderation/README.md) covers reports and blocking. Players can send feedback with a screenshot from the page of a first-party game, and moderators read it at `/moderation/feedback`. See [feedback](decisions/0041-game-feedback.md).

[Hosting](../deploy/README.md) covers the container image, every setting, reverse proxy requirements, and backups.

Lasting decisions are recorded in [`docs/decisions`](decisions) in MADR-lite form, one file each, named `YYYY-MM-DD-<slug>.md`. To change course, add a new record that supersedes the old one. Fonts are used under the [SIL Open Font License](fonts-OFL.txt). Sounds are CC0 recordings, [listed by source](../apps/web/src/app/sounds/sources.json).

# Real-time games and replays

A real-time game runs on the player's device at a fixed rate. The device records inputs, and the server replays them in the sandbox to find the result. [`games/hop`](../../../../games/hop) is a complete example.

## Write one

```tsx
import { defineGame, useRealtime } from 'zolvery';

export const game = defineGame({
  name: 'Dash',
  moves: {},
  setup: () => ({ x: 0 }),
  realtime: {
    rate: 60,
    maxSteps: 3600,
    tick: (s, inputs: 'go'[], { random }) => {
      if (inputs.includes('go')) s.x += random.int(1, 3);
    },
    sample: (s, { step }) => (step % 30 ? null : 'go'),
  },
  end: (s) => (s.x > 100 ? { winners: [0] } : null),
});

export default function View() {
  const run = useRealtime<typeof game>();
  return <button onClick={() => run.input('go')}>{run.state.x}</button>;
}
```

- `useRealtime` takes `running`, `onStep`, `onFrame(state, alpha)` for canvas drawing, and `holdMs`. It returns `state`, `step`, `phase`, `over`, and `input`. `useLoop` is a plain fixed-rate loop.
- A game has one seat and no `moves`, `view`, `bot`, or `turn`. Reaching `maxSteps` ends the run.
- The player can read all state, daily content, and future chance. Don't hide secrets there.
- Keep everything `tick` needs in `state` as plain data. State is copied every 600 steps.
- `Math` and `**` give the same results everywhere. `Math.random`, `Date`, `Intl`, locale methods, and browser globals are refused in rules, so keep view-only code in functions the rules don't call.
- `sample` plays the game for the publish check and for `autoplay()` in tests.

## Limits

`REPLAY` in `packages/kit/src/realtime/tape.ts`: 60 steps a second, 18,000 steps, 3,000 inputs of 64 characters, 48 KB of inputs, and 64 KB of state. `REPLAY_LIMITS` in `meter.ts`: one replay at a time, six waiting, about 8% of one CPU, and 4 s per replay. Work beyond that is refused as busy and the client retries.

A full two-minute run of Hop replays in about 0.2 s. Forty players handing in full runs at once peaked near 125 MB, and near 140 MB while a game was being published.

## API

Types are in `packages/kit/src/platform/replay.ts` and `matches.ts`.

- `POST /api/matches/:id/begin` marks a run as started. Opening the game again after that closes the run and spends its daily attempt.
- `POST /api/matches/:id/replay` takes a `Tape` and returns the finished `LiveMatch`. Sending the same tape again is safe. `ranked` is false when the boards were reset during the run. Runs faster than real time are refused.
- `POST /api/replay/traces` takes the sample run a maker's device recorded.

Duration on boards is the time simulated.

## Cross-engine check

`crossCheck` is registered with `PUBLISHING.addCheck`. The server never runs a maker's code natively, so the editor records the sample run in a hidden frame and the CLI records it in a restricted child process. The server replays that run and compares a fingerprint of the state after every 600 steps. It also requires each chunk to fit a small work budget. `pnpm build` and `zolvery test` run both sides locally.

Without a recorded run, as when `PUBLISHING.check` tries proposed files, the check replays a run recorded on the server and says so.

## Hosts

A `MatchHost` for real-time matches adds `run: RunHost` and puts `run` in the observation. `createLocalHost` and `liveHost` do this. Wrappers around a host must pass `run` on.

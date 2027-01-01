# Voice control prototype

Throwaway research code. It turns a spoken-style command into one move in a real game. Nothing in the app uses it.

Needs `OPENROUTER_API_KEY` in the environment, `pnpm build --skip-checks`, and Playwright's Chromium.

## Try it

```sh
# Complete legal moves, for the 13 games listed in legal.ts
AHEAD=12 node marketing/voice/run.mjs legal play royal-game-of-ur "?" "move my front piece"
node marketing/voice/run.mjs legal play chess "pawn to e4"

# Whatever controls are on screen, for any turn-based game
node marketing/voice/play.mjs four-in-a-row "drop it in the middle"
```

`?` prints the choices. `SEED` picks the match and `AHEAD` plays that many moves first. `VOICE_MODEL` picks the decision model (default `typesafe/jev-1.16`; `google/gemini-decision-2` also works).

## Demo videos

### Record a take

Takes live in `marketing/specs/<set>/takes.ts`. Take names are shared across sets, so prefix yours.

```ts
// @ts-nocheck
import { voiceTake } from 'kit';
export const takes = {
  'my-ur': voiceTake('my-ur', 'royal-game-of-ur', {
    open: { seed: 3 }, at: 30,                      // as in moment(): at, choose, win, max, setup
    crop: ['.z-seats', '.u-board', '.z-dice-row'],
    countdown: 1.5,                                 // seconds; also tempo, lead, tail, reply, cue
    say: [
      ['Move my front piece.', { expect: 'go', cancel: 'Wait, never mind.' }],
      ['Bring in a new one.', { expect: /new piece/ }],
    ],
  }),
};
```

Each line is spoken, transcribed, and sent to the model, and only the chosen move is played. `expect` ('go', 'ask', 'miss', a RegExp on the label, or a function) stops the take on any other answer and notes it in `.data/marketing/voice/logs/rejected.jsonl`. It never changes an answer. After an 'ask', the next line answers it ("The second one." or a description). Other options for a line: `confirm`, `wait`, `countdown`, `after`, `before(choice)`, `then(entry)`, `cue`. Use `script: async (v, c) => { await v.say(...); await v.reply(); }` for more control.

For your own page, such as a compact mini view, use `pageTake`:

```ts
import { pageTake, sim, legalTurn, describe } from 'kit';
const s = sim('four-in-a-row'); let m;
takes['my-mini'] = pageTake('my-mini', {
  slug: 'four-in-a-row', w: 400, h: 360,
  html: '<div id="g"></div>',                       // or url: 'http://localhost:3700/widget/chess'
  setup: async (c) => { m = await s.start({ seed: 1 }); await draw(c, m); },
  turn: () => legalTurn(s, 'four-in-a-row', m),
  // or: () => ({ game: 'Chess', context: '...', moves: describe([{ label: 'Pass', about: ['skip'], move: 'pass', spots: { to: '#pass' } }]) })
  play: async (choice, c) => { m = await s.move(m, choice.move); await draw(c, m); },
  spots: (choice, turn, c) => ({ to: `#cell-${choice.move[1]}` }),
  say: ['Drop it in the middle.'],
});
```

`spots` is `{ from, to, via: [], also: [], round }`, each place a selector, locator, or `{ x, y, width, height }` in page pixels. With `from` and `to` an arrow is drawn. Without `spots`, grid moves look for `[data-cell]` elements. `c.ev(fn, arg)`, `c.loc()`, `c.cue('place')`, `c.mark()`, and `c.rec()` work as in other captures. CSS and Web Animations are stepped frame by frame.

For any other recorder, call `voice(r, { take, slug, turn, play, spots })` after starting it, `await v.say(line, opts)`, then `await v.stop()`. That covers `open()`, `app.film()`, your own `recorder()`, and the `r` inside `app.record()`, where `stop` is unnecessary and waiting on models is cut from the footage. `scope` sets the frame selectors resolve in. `free: ["confirm"]` or `["cancel"]` sends those words to the model when the game itself uses them.

### Mini mode

`miniTake` plays a game in mini mode. Choices come from `describeMini()`, moves go through `playMini()`, and the picture is the one widgets draw, with pieces moving between turns. It takes the options of `voiceTake` and:

```ts
takes['my-mini'] = miniTake('my-mini', 'chess', {
  seed: 7, at: 4, size: [300, 328],                 // or line: moves to make first
  wording: 'legal',                                 // shorter labels from legalTurn() where it has them
  reword: (m) => undefined,                         // a shorter label for a choice
  frame: { desk: { w: 480, h: 400, html, css } },   // a page the window floats on
  steps: (s) => s.slice(0, 1),                      // leave out the replies
  say: ['Castle kingside.'],
});
```

`MINI=1 pnpm marketing tool voice chess 1-20 'castle'` searches mini mode moments, and `SHOTS=<dir>` draws them. `specs/mini-voice` is a full example.

### Find and try moments

```sh
pnpm marketing tool voice royal-game-of-ur 3 captures      # slug, seed, pattern over the choices
ASK="knock that one off|move a piece" LIMIT=3 pnpm marketing tool voice royal-game-of-ur 3 captures
VOICE_TRY=1 pnpm marketing capture my-ur --jobs 1           # dry run: prints answers, saves no frames
pnpm marketing capture my-ur
```

Lines and decisions are cached in `.data/marketing/voice/`, so the real run repeats the dry run. `VOICE_FRESH=1` asks the model again. A dry run ends by reporting the take as failed, which is expected. Defaults are `google/gemini-decision-2` (`VOICE_MODEL` or `model`) and `elevenlabs/eleven-v4:jessica` (`VOICE_SPEAKER` or `speaker`; `will`, `chris`, `sarah`, `liam`, and `laura` also scored well). A line may be `{ file: '/path/to.wav' }` for a real recording.

### Compose the video

```js
// marketing/specs/<set>/<name>.mjs
import { spoken, voiceVideo, voiceStill, voiceLog } from '../../compose/index.mjs';
const demo = () => voiceVideo({
  music: 'kitchen-table',
  scenes: [
    spoken('my-ur', 'Play a 4,500-year-old game out loud', { from: 's0-6', to: 'm1+30' }),
    spoken('my-mini', 'Take a turn from your desktop', { enter: 'up', quick: 1.8 }),
  ],
});
export const videos = { demo };
export const stills = { 'demo-still': () => voiceStill(demo(), [0, 'd1+25']) };
```

`pnpm marketing preview <set>` writes a review sheet to `.data/marketing/review/`, and `pnpm marketing render <set>` writes `.data/marketing/out/<set>/`.

- Marks per line: `s<k>` speech starts, `d<k>` answer shows, `m<k>` move plays, `x<k>` cancelled. Offsets are frames at 30 fps. Scenes last as long as their footage, rounded to a beat, unless given `dur` or `beats`.
- `quick` speeds up only what follows each move. Leave speech at 1x.
- Scene options: `enter` ('up', 'left', 'zoom'; default pushes from the right), `cut: false`, `kicker`, `name`, `crop`, `zoom`, `marks` (highlight scale), `dark` (true or false; detected by default), `calm` (reduced motion), `stay`, `quiet`, `voiceGain`, `sfx`, `cues`, and `layers` built with `place()` and `box()`.
- `look`: `bare` (no gray panel), `slot`, `panelH`, `pad`, `size`, `below`, `css`, and `pill` (`{ x, y, w, h, size, idle, compact, align }` or `false`).
- Narration is mixed in automatically and the music dips under it. Tune with `mix: { voice: 0.16, duck: 0.4, music: 0.5, fx: 0.9 }`. `narrate: [[seconds, file]]` adds speech outside a take.
- The end card shows both store badges and a small "Prototype of hands-free play" line. Change them with `stores` and `end: { note, head, sub }`.
- A plain trailer spec also draws highlights and mixes speech, with a pill at a default spot that `look.pill` moves. For a custom stage layout, call `voicePill(parent, events, opts)` and `voiceMarks(parent, events, map, scale, { dark, calm })` from `compose/stage/voice.js`.

### Save the log

Each take writes `.data/marketing/voice/logs/<take>.json`. For just what a video shows:

```sh
node --input-type=module -e "const v = await import('./marketing/specs/<set>/<name>.mjs'); const { voiceLog } = await import('./marketing/compose/index.mjs'); voiceLog(v.videos.demo(), '/path/log.json')"
```

## Parts

| File | Does |
| --- | --- |
| `take.ts`, `audio.mjs` | Record voice takes and speak, transcribe, and cache lines. `compose/voice.mjs`, `compose/stage/voice.js`, and `audio/mix.mjs` draw and mix them. |
| `decide.mjs` | `decide(turn, heard)` returns `go`, `ask`, or `miss`, the chosen move, up to three options, and an icon. `fixed(heard)` catches cancel, confirm, undo, help, and pause. |
| `describe.mjs` | Adds plain words for position, direction, and size. `fromWidget` and `fromControls` build choices. `shown` tells repeated labels apart. |
| `legal.ts` | `legalTurn(sim, slug, match)` builds choices from the player's own view. |
| `adapters.ts` | Stand-in move lists for nine games. |
| `controls.js`, `harness.mjs` | Read and tap controls inside a game frame. |
| `collect.mjs`, `prep.mjs`, `generate.mjs`, `eval.mjs` | Gather turns, write test commands, and score them. |
| `speech.mjs`, `compare.mjs`, `ablate.mjs`, `enrich.mjs`, `finetune.py` | Speech round trip, model comparison, metadata tests, small fine-tune. |

## Known gaps

- On screen, a move that takes two taps takes two commands, and overlapping cards can share a position.
- `adapters.ts` covers only the common combinations in Yacht Dice and Liar's Dice.
- `fixed` matches whole phrases, so a game with its own "Undo" or "No" button needs those routed to the game.

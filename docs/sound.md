# Sound

Games sound like pieces on a table: wood, glass, cards, dice, and small acoustic instruments. The kit holds one general catalog of 103 sounds and 8 loops, each named for what it sounds like, and every game picks from it. The app plays them, so one switch in the top bar mutes every game on that device.

## What sounds by itself

Most games need no code.

- Pieces on a `Grid` sound as they land, are taken, or turn over.
- Cards sound as they are dealt, played, flipped, and swept. Dominoes and mahjong tiles sound like stone.
- Dice roll. `Status` and beats sound `good` or `bad` by their tone.
- Refused moves sound `nope`, and other presses get a quiet `tap`.
- `useCountdown` and the countdown before a real-time match tick and start.
- Shots shown by `useShots` sound their launch, hits, bumps, and drops.
- A turn arriving online sounds `turn`. The end of a match sounds `win`, `lose`, or `draw` (`end` after a cooperative game with nothing to win) together with the result under the game, once `useBeat`, `useReveal`, `useTrick`, `usePace`, and `useReplay` have shown the last moves, waiting at most ten seconds. A `useReplay` marked `recap` holds neither back.

Opening a match already under way and stepping back through moves are silent. Reduced motion leaves sound on.

## Choosing sounds

```tsx
// What pieces inside sound like: wood, glass, stone, metal, paper, or soft.
<Board material="glass">

// Whenever a value changes, after moving pieces have landed.
useSound(state.coins, (was, now) => (now > was ? 'coin' : null));
useSound(state.chest, (_, open) => open && ['open', { sound: 'sparkle', delay: 200 }]);

// Straight from a press or a timer.
playSound('nope');
playSound('hit', { force: 0.4, pitch: -3 });

// For as long as something moves.
useSoundLoop('rolling', moving ? 0.6 : 0);
```

| Option     | Range          | Effect                                                     |
| ---------- | -------------- | ---------------------------------------------------------- |
| `force`    | 0 to 1         | Softer sounds are quieter and duller.                      |
| `pitch`    | -12 to 12      | Semitones up or down.                                      |
| `delay`    | 0 to 3000      | Milliseconds to wait.                                      |
| `material` | One of the six | Changes `tap`, `place`, `take`, `flip`, `hit`, and `bump`. |

A beat takes a `sound`, or `sound: false` for silence. A clip for `useReplay` takes `sounds: [{ t, sound }]`, with `t` in seconds. `useShots` takes `sounds` to replace its defaults and `outcome(play, roll)` for one more sound when a shot lands.

Real-time games compare the state before and after each step. The simulation itself stays silent.

```ts
useRealtime({
  sounds: {
    collect: (was, now) => now.score > was.score,
    bump: (was, now) => jolt(was.ball, now.ball, 800),
    note: (was, now) => now.combo > was.combo && { pitch: now.combo * 2 },
  },
  loops: { rolling: (s) => s.speed / 500 },
});
```

Games built on `teamSport` get their sounds from `sportSounds`, which voices starts, passes, shots, catches, steals, dashes, bumps, posts, goals, and the clock. Each player hears goals from their own side.

```ts
useRealtime({
  glide: sport.glide(),
  ...sportSounds(sport, me, { pass: 'throw', shot: 'throw', bump: 'bounce', dash: false }),
});
```

`flights` gives sounds to shots the game names itself, `move: 'gliding'` adds a loop that follows the player's runner, `balls` lists every ball in a game with several, and `sounds` and `loops` add more. A goalie or anything else that stops a free ball sounds `thud` when the rules set the ball's `by` to -1 and its `age` to 0.

Sound is for the view only. Always show on screen what a sound means, and use few of them. Games can't bring audio of their own: the editor refuses audio uploads and the review scan warns about Web Audio and `<audio>`.

## Examples

| Game                                                                           | Sounds it picks                                                                                                                   |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| [Hockey](../games/hockey/sounds.ts)                                            | `sportSounds` with a `gliding` loop: `whistle`, `tok` to pass, `smack` to shoot, `clank` off a post, `skid`, `score` with `cheer` |
| [Pinball](../games/pinball/game.tsx)                                           | `twang` to launch, `pop` at a different pitch per bumper, `ding`, `sparkle`, `drop`                                               |
| [Slot cars](../games/slot-cars/game.tsx)                                       | A `whirring` loop that rises with speed, `sliding`, `clatter`                                                                     |
| [Hop](../games/hop/game.tsx)                                                   | `jump`, `boing`, `land`, and `collect` climbing a scale                                                                           |
| [Darts](../games/darts/game.tsx)                                               | `throw`, `thunk`                                                                                                                  |
| [Mini golf](../games/mini-golf/game.tsx)                                       | `tok`, `splash`, `oops`                                                                                                           |
| [Pool](../games/pool/game.tsx), [Shuffleboard](../games/shuffleboard/game.tsx) | `clack`, `slideLong`, `clatter`                                                                                                   |
| [Basketball](../games/basketball/sounds.ts)                                    | `sportSounds` with `throw`, `clap` to catch, `clank` off the rim, `slam` for a dunk, `bonus` for a three                          |
| [American football](../games/american-football/sounds.ts)                      | `snap` to start a play, `throw`, `clap` to catch, `thud` on a tackle, `score` with `cheer`                                        |

## How it works

The view gathers sounds, merges duplicates, and sends them over the `sound` bridge call at most 15 times a second ([`runtime/sound.ts`](../packages/kit/src/runtime/sound.ts), [`view/sound.ts`](../packages/kit/src/view/sound.ts)). [`apps/web/src/app/sound.ts`](../apps/web/src/app/sound.ts) holds the setting and loads the [mixer](../apps/web/src/app/sounds/mixer.ts) once a board is ready with sound on. The mixer plays up to 8 sounds at once, varies repeats slightly, and limits their sum with a fixed curve, so every browser plays at the same loudness.

One global switch controls sound in every game. It sits in the top bar of game pages and tables at every width, in the footer of embeds, and in the toolbars of the editor and review. Games have no sound setting of their own and can't change this one.

Sound is on by default, and off in embeds and chat apps until the player turns it on. Browsers keep it silent until the first press or key.

Recordings live in `apps/web/src/app/sounds/` as one mono MP3 per group, about 700 KB in all. Only the core group, about 100 KB, loads with every game. Other groups load when a game uses them. `packs.json` gives each take's start and length in seconds, and `t` marks tuned notes that keep their exact pitch. Each file opens with a short marker peaking at 0.105 s, which corrects for decoders that pad the start.

`pnpm e2e e2e/sound.spec.ts` checks sound in Chromium. `pnpm e2e:sound` runs the same checks in WebKit and Firefox, installed with `pnpm exec playwright install webkit firefox`. On Linux, Firefox plays nothing without an audio server such as PulseAudio.

Every recording is CC0. [`sources.json`](../apps/web/src/app/sounds/sources.json) lists where each clip came from. To add a sound, record its source there, add its takes to a pack, and add its name to [`ui/sounds.ts`](../packages/kit/src/ui/sounds.ts). Name it for the sound, so that any game can use it.

## Catalog

### Core

What the kit plays by itself: touches, pieces, cards, dice, answers, and results.

| Name    | Sound                                            |
| ------- | ------------------------------------------------ |
| `tap`   | A light fingertip tap for selecting and pressing |
| `place` | A piece set down on the board                    |
| `take`  | One piece knocking another away                  |
| `flip`  | A piece turned over                              |
| `hit`   | Two hard pieces colliding                        |
| `bump`  | Something meeting a wall or rail                 |
| `drop`  | Something falling into a hole or cup             |
| `card`  | A card laid on the table                         |
| `deal`  | Several cards dealt in a row                     |
| `sweep` | Cards or pieces gathered together                |
| `roll`  | Dice tumbling onto the table                     |
| `good`  | A right answer or a point                        |
| `bad`   | A wrong answer or a miss                         |
| `nope`  | A refused move                                   |
| `turn`  | Your turn has come                               |
| `tick`  | One tick of a clock or countdown                 |
| `go`    | Play begins                                      |
| `end`   | Time is up                                       |
| `win`   | You won                                          |
| `lose`  | You lost                                         |
| `draw`  | A draw, or a shared finish                       |

### Knocks and hits

Knocks and hits of different weights and materials.

| Name         | Sound                                   |
| ------------ | --------------------------------------- |
| `knock`      | A firm knock on a wooden box            |
| `knockLight` | A small, light knock                    |
| `knockHeavy` | A big, heavy knock                      |
| `clack`      | Two hard sticks struck together         |
| `clink`      | Glass touching glass                    |
| `clank`      | A small metal object struck             |
| `tok`        | A hollow wooden tok                     |
| `thud`       | Something soft and heavy landing        |
| `slam`       | A hard, flat slam on the table          |
| `smack`      | A sharp smack, as from a paddle or bat  |
| `crack`      | A twig or shell cracking                |
| `thunk`      | Something pointed sticking into a board |
| `click`      | A small latch or switch clicking        |
| `crash`      | A tower of blocks tumbling down         |
| `clatter`    | A handful of small pieces scattered     |
| `stack`      | A chip added to a stack                 |
| `coin`       | A coin picked up or paid                |
| `coins`      | A handful of coins                      |

### Bounces and pops

Bounces, springs, hops, steps, pops, and water.

| Name          | Sound                                |
| ------------- | ------------------------------------ |
| `bounce`      | One bounce of a rubbery ball         |
| `bounceLight` | One bounce of a small, light ball    |
| `bounceHeavy` | One bounce of a big ball             |
| `settle`      | A dropped ball bouncing to rest      |
| `boing`       | A springy boing                      |
| `twang`       | A stretched band let go              |
| `jump`        | A quick hop upward                   |
| `land`        | Landing after a hop                  |
| `step`        | One soft footstep                    |
| `pop`         | A cork or bubble popping             |
| `plop`        | A rounder, deeper plop               |
| `drip`        | A single drop of water               |
| `splash`      | A small splash                       |
| `snap`        | A finger snap                        |
| `clap`        | One hand clap                        |
| `puff`        | A soft puff, for something vanishing |

### Slides and scrapes

Slides, scrapes, strokes, and things rolling or spinning to a stop.

| Name        | Sound                                         |
| ----------- | --------------------------------------------- |
| `slide`     | A piece slid across the table                 |
| `slideLong` | A long slide that slows to a stop             |
| `glide`     | A smooth, light glide over a polished surface |
| `push`      | Something heavy pushed a short way            |
| `scrape`    | A rough scrape                                |
| `skid`      | A skidding stop                               |
| `brush`     | A soft brush stroke                           |
| `scribble`  | A few strokes of a pencil                     |
| `erase`     | Rubbing out a mark                            |
| `creak`     | A short wooden creak                          |
| `rollAlong` | A ball rolling a short way                    |
| `spin`      | A spinner whirring down to a stop             |
| `crank`     | A ratchet or wind-up key turned               |

### Whooshes

Movement through the air.

| Name      | Sound                              |
| --------- | ---------------------------------- |
| `whoosh`  | Something swinging through the air |
| `swish`   | A quick, light swish               |
| `throw`   | Something tossed                   |
| `flutter` | Cloth or wings fluttering          |
| `rise`    | A playful slide upward             |
| `fall`    | A playful slide downward           |

### Cards and dice

More for cards, dice, pages, and boxes.

| Name      | Sound                          |
| --------- | ------------------------------ |
| `shuffle` | A deck of cards shuffled       |
| `fan`     | Cards fanned out               |
| `page`    | A page turned                  |
| `shake`   | Dice or tokens shaken in a cup |
| `rattle`  | A short rattle of a shaker     |
| `open`    | A box or door opening          |
| `close`   | A box or door closing          |

### Notes and chimes

Notes, chimes, and short melodies for rewards and surprises.

| Name        | Sound                                            |
| ----------- | ------------------------------------------------ |
| `note`      | One marimba note; shift its pitch to play a tune |
| `pluck`     | One plucked string                               |
| `chime`     | One soft chime                                   |
| `ding`      | A small bright bell                              |
| `collect`   | Picking up something nice                        |
| `bonus`     | A bonus or a streak                              |
| `sparkle`   | A shimmer of tiny bells                          |
| `jingle`    | A shake of little bells                          |
| `reveal`    | Something hidden is shown                        |
| `alert`     | A gentle call for attention                      |
| `oops`      | A small, friendly mishap                         |
| `powerUp`   | Getting stronger or faster                       |
| `powerDown` | Getting weaker or slower                         |
| `gong`      | A low gong for a big moment                      |

### Drums and signals

Drums, whistles, applause, and scoring.

| Name       | Sound                           |
| ---------- | ------------------------------- |
| `drum`     | A hand drum                     |
| `drumHigh` | A higher hand drum              |
| `drumLow`  | A deep drum                     |
| `drumroll` | A short drumroll                |
| `whistle`  | A short referee whistle         |
| `toot`     | A toy whistle toot              |
| `cheer`    | A little round of applause      |
| `score`    | A point scored in a lively game |

### Loops

Sounds that go on for as long as something moves.

| Name       | Sound                               |
| ---------- | ----------------------------------- |
| `rolling`  | A ball rolling on and on            |
| `sliding`  | Something sliding on and on         |
| `gliding`  | A smooth, airy glide that goes on   |
| `rumbling` | Heavy wheels or a big rolling stone |
| `whirring` | Small wheels or a spinning toy      |
| `ticking`  | A steady clockwork ticking          |
| `shaking`  | Sand or beads pouring               |
| `drumming` | A rolling drum that builds suspense |

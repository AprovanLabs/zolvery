# Voice control

Lets signed-in players play by speaking. A microphone in the top bar of a game page turns it on, and a pill under the game shows what was heard and what will happen. [The server](../../../server/src/voice/README.md) decides which move was meant.

## Trying it

```sh
ZOLVERY_FLAGS=zolvery-voice ZOLVERY_AI_FAKE=1 pnpm dev
```

Sign in and open a game with a [mini view](../../../../docs/mini-mode.md), such as Chess. The stand-in model matches shared words. Without speech recognition the page takes typed commands.

## How it works

- `index.tsx` fills the `match.bar`, `match.dock`, and `match.settings` slots and loads the rest only for players with the `zolvery-voice` flag.
- `choices.ts` turns a mini description into choices. The model reads a second description with numbered seats, so players' names stay on the device.
- `control.ts` follows one match: hearing, deciding, the countdown, and playing through the match host. Fixed words such as "cancel" and exact move names never reach the model.
- Moves go through a `miniSession()` from `zolvery/runtime`. It remembers what was filled in a puzzle so "undo" works, reports what a check found and the `news` of a draft or a move, such as a hint or a word found, and shares drafts with the game's frame.
- `local.ts` understands words to enter, several picks in one breath ("two aces"), and "undo" without the model. Only when several moves could be the undo does the model choose among them.
- A move whose mini action has a `caution` waits for a yes and shows the reason in the pill.
- `wording.ts` shapes labels and the help list.
- `speech.ts` holds the `Recognizer` interface, the browser's recognition, and a native app's over the [`listen` call](../../../../docs/app-contract.md#listening).
- `Pill.tsx`, `icons.tsx`, and `voice.css` draw the pill. Its strip keeps one height, so the game doesn't move. On a wide window it sits beside a game too tall to leave room below.
- `Marks.tsx`, `marks.ts`, and `marks.css` point out the waiting move or the numbered options on the board. `control.aim()` says which choices, and [`zolvery/locate`](../../../../packages/kit/src/locate/index.ts) finds their targets in the frame. Unsure matches draw nothing, and the pill moves up off any target it would cover.
- `state.ts` keeps consent and preferences on the device.

## Supporting a game

Give puzzles `puzzle` from `miniSheet()` or `miniSteps()`, and share setup through a `draft`.

Add a mini view. `scripts/voice.test.ts` then checks that its moves can be offered. Real-time, group, and online-only games are left out, and so are online tables.

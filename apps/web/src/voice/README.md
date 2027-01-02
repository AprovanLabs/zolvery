# Voice control

Lets signed-in players play by speaking. A bar that swaps between Touch and Voice, before a game and under Preferences in a match's More or Details dialog, and a microphone in the top bar all turn it on for the whole account. A pill under the game shows what was heard and what will happen. [The server](../../../server/src/voice/README.md) decides which move was meant.

## Online tables

Seated players at casual tables get the same controls, in the lobby before a game and during it. [`beside.tsx`](../table/beside.tsx) fills the slots there. Ranked tables, spectators, and chats leave them out. Tables reuse the same controls, so voice-only views, free answers, and every area's readers work there too. An online-only game offers voice through a [voice-only view](../../../../docs/mini-mode.md#voice-only-views). When an answer becomes several moves, [`unnamed.ts`](unnamed.ts) numbers the seats in what the model reads of them. See [the decision](../../../../docs/decisions/2027-01-01-voice-at-casual-tables.md).

## Around the app

Voice navigation lets players move between pages by speaking. Its switch is on the account page, apart from the one for games, and needs the flag `zolvery-voice-navigation` too. See [the decision](../../../../docs/decisions/2027-01-02-voice-navigation.md).

- `navigate/page.ts` reads the controls in the topmost dialog or menu, or else on the page, from their accessible names. Give a control a clear name and it can be said. Mark text that is the same for everyone with `data-replay="show"` so the model may read it. Everything else is matched on the device.
- `navigate/read.ts` understands commands on the device and picks the few choices worth sending to the model. `alsoFor()` there holds other ways to ask for common controls. `navigate/catalog.ts` finds games and categories.
- `navigate/navigator.ts` hands each reading to `createControl()` as a moment with its own area.
- `navigate/handoff.ts` shares one microphone with a match's voice control, which passes on commands for the app through `Setup.outside`.
- `common.tsx` holds the consent dialog, the decision client, the dock, and the settings both use.

## Trying it

```sh
ZOLVERY_FLAGS=zolvery-voice,zolvery-voice-navigation ZOLVERY_AI_FAKE=1 pnpm dev
```

Sign in and open a game with a [mini view](../../../../docs/mini-mode.md), such as Chess. The stand-in model matches shared words. Without speech recognition the page takes typed commands.

## How it works

- `index.tsx` fills the `game.preferences`, `match.bar`, and `match.dock` slots and loads the rest only for players with the `zolvery-voice` flag.
- `choices.ts` turns a mini description into choices. The model reads a second description with numbered seats, and names in what was said are swapped for the same seats, so players' names stay on the device. Past 40 choices on a grid, `within()` sends only the moves the words point to, with fewer facts, plus every move off the grid. Large boards cut their own lists the same way. For any other list past 150 choices, `firstTry()` may offer a few that share telling words with the command, and a miss there asks again with the full 150.
- `control.ts` follows one match: hearing, deciding, the countdown, and playing through the match host. Fixed words such as "cancel" and exact move names never reach the model.
- `noise.ts` notices talk in the room while the microphone stays open. [`aside.ts`](../../../../packages/kit/src/voice/aside.ts) says whether words could be meant for the game. Off-topic misses pass quietly, a waiting move outlasts other talk, and after several such phrases the room counts as noisy until the next move. See [the decision](../../../../docs/decisions/2027-01-01-voice-background-talk.md).
- Moves go through a `miniSession()` from `zolvery/runtime`. It remembers what was filled in a puzzle so "undo" works, reports what a check found, and shares drafts with the game's frame.
- `local.ts` understands words to enter, several picks in one breath ("two aces"), places on a grid ("5 in row 2, column 9"), and "undo" without the model. Naming only a cell asks what goes there. A fixed word that could also be entered, such as "stop", is asked about when it has nothing else to do. Only when several moves could be the undo does the model choose among them.
- `answers.ts` reads answers (listed names, single words, numbers, ranges, letters) on the device and asks the readers in `areas/`. One command goes through fixed words, an open step, exact names, an area's `read`, `local.ts`, open answers, an area's `fallback`, and then the model.
- A move whose mini action has a `caution` waits for a yes and shows the reason in the pill.
- When unclear words have one candidate, `offer()` in `control.ts` plays it after twice the usual countdown, which can be cancelled. It still asks first for a move with a `caution`, under "Ask me", in a noisy room, and for a fixed word with nothing else to do. See [the decision](../../../../docs/decisions/2027-01-02-voice-single-guess.md).
- `wording.ts` shapes labels and the help list, which spreads its examples over the board and keeps room for hints and checks.
- `chips.ts` gives choices their compact form in the pill and decides whether they fit one row. `control.ts` records the layout as `form` on the face: one `row`, a short prompt for choices pointed out on the `board`, or an `open` pill that grows.
- `speech.ts` holds the `Recognizer` interface, the browser's recognition, and a native app's over the [`listen` call](../../../../docs/app-contract.md#listening). Some devices sound whenever the microphone opens, so one session serves as long as it can: phrase after phrase, and from one match to the next through `handedOver()`.
- `Pill.tsx`, `icons.tsx`, and `voice.css` draw the pill. On a wide window it sits beside a game too tall to leave room below.
- `press.ts` opens the pill's menu when it is held, right-clicked, or given the menu key. The menu turns voice off, and listening rests while it is open. See [the decision](../../../../docs/decisions/2027-01-02-voice-pill-menu.md).
- `room.ts` splits the window between the game and the pill, so the pill never covers the game. A game a little too tall is drawn smaller, and a much taller one scrolls in its own space. The strip has a fixed height (`--voice-tall` in `voice.css`) and grows only for an open pill, so new content has to fit that height.
- `Highlights.tsx`, `marks.ts`, and `marks.css` point out the waiting move or the numbered options on the board. `control.aim()` says which choices, and [`zolvery/locate`](../../../../packages/kit/src/locate/index.ts) finds their targets in the frame. Unsure matches draw nothing. Numbers on the board stand in for the words of options only when each mark shows its whole move.
- `Coords.tsx` draws quiet row, column, and point labels over boards that don't print them, for as long as voice is on. [`coordsOf()`](../../../../packages/kit/src/locate/coords.ts) copies them from the names of mini targets, reading rows and columns with the same `placesIn()` that understands spoken moves, and works out where they fit.
- `state.ts` shares whether voice is on through [`synced()`](../app/synced.ts), which keeps that choice with the account. Other tabs hear of a change at once, and other devices when they are looked at again or show a control. Consent and the other preferences stay on the device, so each device asks once before it listens. Consent names the provider that reads commands and lapses when that changes. A match opens listening. Turning voice off mid-match stops the microphone and drops any move still waiting. When voice comes on from elsewhere during a match, the pill waits for a tap.

## Supporting a game

Give puzzles `puzzle` from `miniSheet()` or `miniSteps()`, and share setup through a `draft`. `news` on a draft move or on a view tells the player what came of a move, such as a hint or a word found.

Hold a finished round on screen with `useRecap()` in the game's view. [`followRecap()`](../../../../packages/kit/src/runtime/interlude.ts) in the mini session then offers only the way on, which answers to "next", "continue", and the like without the model. See [Between rounds](../../../../docs/mini-mode.md#between-rounds).

Add a mini view, or a [voice-only view](../../../../docs/mini-mode.md#voice-only-views) for free answers and boards too large for a widget. Write places as "row 2, column 9" in labels so they are read on the device and drawn beside the board, and give moves that step through entries the aliases "next clue" and "previous clue". `scripts/voice.test.ts` then checks that its moves can be offered. Real-time and group games are left out, and so are ranked tables.

`pnpm voice-survey [slug] --show` reports, after `pnpm build`, how many moves can be highlighted, where each one lands, and which coordinate labels the board gets. Clear labels on a game's controls and in its mini view help. `--save file` keeps what was sampled and `--from file` measures it again.

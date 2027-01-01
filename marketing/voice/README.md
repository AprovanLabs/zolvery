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

## Parts

| File | Does |
| --- | --- |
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

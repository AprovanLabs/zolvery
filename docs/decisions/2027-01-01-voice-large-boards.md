# Large boards and ciphers describe their moves compactly for voice

- **Status**: accepted. Extends [voice-only views](2027-01-01-voice-only-views.md).
- **Date**: 2027-01-01

## Context

Viking Chess opens with 116 moves, Gomoku has up to 225 points, and Scoop and Spill allows about 900. Listing each as a tap makes views heavy and sends long lists to the model. Nonogram needs one command for several squares, and ciphers need care with spoken letters.

## Decision

- `miniTravel`, `miniPut`, `miniRanges`, and `miniCipher` put a compact description of what is possible in `cues.board` and add one custom `answer`.
- One function, `boardMove()` in `mini/areas/board-play.ts`, turns a command into a move. The answer's `resolve` runs it in the sandbox. The device runs the same function to refuse early, to ask between readings, and to build the choices a model may pick from.
- Commands are parsed on the device (`voice/board*.ts`). Choosing a piece, a line, or a cipher sign opens a step that shows only its question and marks that target.
- Board games use squares such as "e4", which their cells already carry. Puzzles use "row 3, column 4". Both are understood everywhere. Boards without straight columns number only the places in play.
- A letter read from a word that merely sounds alike, and a lone word guessed for a cipher, are asked about first. Whole words are matched only against the pattern and letters on screen.
- On these boards, `shortlistAny()` cuts a list of more than 40 choices down before it reaches the model.
- Other games are treated cautiously. A list that fits in one question (150 choices) goes whole. Past that, when neither an area nor the grid shortlist applies, `shortlistFirst()` offers the few choices that share a telling word with the command, ignoring filler and common game verbs. If the model finds no match among them, it is asked again with the full 150.

## Consequences

- Ordinary commands in these games cost no model call.
- The description in `cues.board` must hold only what the player can see.

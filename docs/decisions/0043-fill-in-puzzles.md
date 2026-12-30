# 0043. Shared rules and controls for fill-in puzzles

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Logic puzzles such as Star Battle, Binary Puzzle, and Dominosa share most of their code: a board of cells, one hidden solution, checks and hints, undo, a difficulty setting, and a daily rotation. Sudoku wrote all of that itself. Generating a graded puzzle with one solution can also take longer than a rules call allows.

## Decision

`sheetPuzzle` in `packages/kit/src/play/sheet.ts` builds the rules of such a game from a maker, a solver, and the range of cell values. The board is one number per cell, 0 is empty, and the moves are `fill`, `check`, and `hint`. A game that gives `read` takes its daily puzzle as text, so moderators can upload one. `write` lets one fill change several cells, as laying a domino does. `solutions` is a bounded depth-first search that counts solutions.

In the view, `useSheet` applies fills at once through `useEdits` and keeps the undo history, and `SheetHeader` and `SheetControls` draw the shared parts. `Grid` gains `regions`, `onPaint`, `onAlt`, and a `color` per cell.

Built-in games ship banks of 800 puzzles made ahead of time by `scripts/puzzles/<slug>.ts`, run with `pnpm puzzles <slug> --yes`. Each generator grades puzzles by the steps a person would take and confirms a single solution. The daily puzzle walks through the 400 medium ones in order, and every play turns, mirrors, or relabels the board.

## Alternatives

- Generating inside `setup`: grading needs many tries, and the result would vary in quality.
- A server-side generator: needs storage and scheduling for puzzles that need no model.
- Moving Sudoku onto `sheetPuzzle`: it has pencil notes, and changing its compiled rules would close open matches.

## Consequences

- A new fill-in puzzle needs only its solver and its view. Games written with AI help can use the same pieces.
- The bank ships in the compiled rules, so a determined player can work out a day's answer, as with Sudoku. Uploaded content avoids that.
- Undo history lives in the view and is lost on reload or after a hint.
- Regenerating a bank changes that game's compiled rules and closes its open matches.

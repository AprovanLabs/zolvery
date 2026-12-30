# 0026. Shared pieces for typed puzzles

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Sudoku, Crossword, and Word Search each take quick input on a grid, offer hints, and rank the day's fastest solve. Sending every keystroke as its own move lags on a server-run match and can pass the frame's limit on pending calls.

## Decision

`useEdits` shows edits at once and sends them in batches, one batch at a time, using the same `apply` function the rules use. `Grid` takes a controlled `cursor` that hears keys from anywhere in the view. `Keypad`, `Status`, and `Controls` draw the keyboard, guidance line, and buttons under a board. Lettered uses the same keyboard and line.

`FASTEST_SOLVE` ranks daily solves that used no hints. `HintButton` inside `Controls` asks before the first hint of a daily match.

## Alternatives

- Ranking by fewest hints, then time: most rows would read 0.
- Adding a time penalty per hint: rules can't read the measured duration.
- Keeping edits on the device until the end: a reload would lose them.

## Consequences

- A refused batch drops the edits queued behind it, and the host shows why.
- `useEdits` assumes each accepted move raises `seq` by one, so it suits solo games.

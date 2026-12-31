# 0078. Steady layouts and paced turns

- **Status**: accepted
- **Date**: 2026-12-31

## Context

Computer players moved every 450 ms, and on the server all at once. In hidden-role games, where most of what happens is told in words, players couldn't follow who did what. Headers, prompts, and controls also changed size with every move, so the whole view jumped.

## Decision

`Heading`, `Status`, `Seats`, `Controls`, `RoleHeader`, and `Roster` keep the tallest height they have had in a match. Outside a `Council` that height is capped. `RoleHeader` reserves room for two lines each of prompt and news, `Controls` takes a `height` to reserve, and `Steady` does the same for anything else. The layout check for submitted games plays a few moves and warns when the main parts keep moving.

One choice of computer speed, remembered on the device beside the other preferences, sets the pause between bot moves in every turn-based game: relaxed (1.5 s, the default), brisk (0.9 s), or fast (450 ms, as before). It sits under Difficulty on the setup screen and in the game's Scores or Details dialog. Moves made together, as in a secret vote, and long runs go quicker.

`useBeat` compares the state before and after a move and tells it for a moment in the header or status line, marking who acted and whom it happened to. `usePace`, `useTrick`, and `useReveal` stretch with the chosen speed.

The server still plays bot moves at once, so nobody at a table waits on another player's choice. For a short while it sends the states in between as `LiveMatch.steps`, each observed for its viewer, and every device replays them at its own speed. `BUDGET.steps` bounds them. A table run on one device follows that device's speed, with each run capped at 5 s.

## Alternatives

- Delaying bot moves on the server: one pace for the whole table, and more timers and writes.
- A history of events on screen: it crowds the view and repeats what the record shows at the end.
- Fixed heights in every game: generated games would keep getting it wrong.

## Consequences

- Beats are derived in the view, so games gain them without changing their rules.
- At the fast speed, in the editor, and in measured frames, no beats are told. Views keep their latest news.
- Browser tests run at the fast speed unless they ask otherwise.

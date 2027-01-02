# Voice control at casual tables

- **Status**: accepted. Amends [Voice control](2027-01-01-voice-control.md).
- **Date**: 2027-01-01

## Context

Voice control was offered only in matches on the game page. The first release deferred online tables ("Online tables don't offer it yet") and gave no further reason. Games played only online were left out with them, by the same rule that keeps them out of widgets. The design already allowed for tables: choices are built on the device from the player's own observation, moves go through the match's usual host, and players' names are replaced by seat numbers.

## Decision

- Seated players at casual tables get the same voice controls as on the game page, through the same `match.bar`, `match.dock`, and `game.preferences` slots. Live and turn-based tables both qualify, wherever the match runs.
- Ranked tables, spectators, and tables inside a chat don't offer it. `playsBeside()` in `apps/web/src/table/seating.ts` holds the rule.
- The flag `zolvery-voice`, the `game.voice` permission, and every limit stay as they are. Guests still play by touch.
- Tables fill those slots with the same host object their frame uses and add no voice code of their own, so [voice-only views, free answers, and step-by-step input](2027-01-01-voice-only-views.md) work at tables as they do on the game page. Free answers are read on the device.
- Voice reads only the observation the table's host gives this player, also on the device that runs a direct match. Spoken moves travel the way tapped ones do.
- When an answer becomes several moves and the model helps choose among them, it reads those moves with seat numbers, as it does listed moves.
- `suitsVoice()` admits online-only games. They describe their moves in a `voiceOnly` view, which widgets leave out.
- The choice between touch and voice appears on the Multiplayer tab of the setup screen and in a table's lobby.

## Alternatives

- A flag of its own: one more switch for the same feature, model, and budget.
- Checking the table on the server: the voice service reads no match, and a caller can already send made-up choices. The limits bound that.
- Offering it at ranked tables too: software can send moves there with or without voice, but starting with casual play is the cautious order.

## Consequences

- Rematches, forfeits, and claims are still made by touch.
- In games where everyone moves at once, another player's move drops a spoken move that is still counting down.
- An answer that takes any words can take talk at the table for an answer. It counts down like any other move, and games where a wrong answer costs dearly can ask for a yes or wait to be asked.
- Talk among players in one room reaches the microphone. Off-turn talk never reaches the model, and [background talk](2027-01-01-voice-background-talk.md) is filtered as elsewhere.

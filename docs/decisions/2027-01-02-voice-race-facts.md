# Voice control reads worked-out facts in races

- **Status**: accepted. Amends [Voice control uses TypeSafe Jev](2027-01-02-voice-jev.md).
- **Date**: 2027-01-02

## Context

Players say "move the back one four" in a race. Jev 1.16 often asked back or missed such commands in Uckers. It subtracts and ranks poorly, and the choices it read said only "Move piece on square 4 to square 8". They also carried the places of the widget's buttons, called a piece still waiting the rearmost, and left the board out of the situation.

## Decision

- When voice control reads a race, `miniRace()` and `miniCourse()` state how far each move goes, whether it spends both dice, where its piece stands among those on the board, and what happens to a stack. `miniRaceFacts()` gives the same facts to races built otherwise.
- A move that brings a waiting piece on is described as that and stays out of the ranking.
- For voice control, every move of a course runs between its two ends on the board, with no buttons and no directions taken from the drawing. Bare squares are called empty, so the occupied ones fit in the situation.
- Widgets and watches keep the views they had.

## Alternatives

- Lower thresholds: on commands held back from tuning, they added three wrong moves for every five more right ones.
- Other wording for the prompt, other forms for the choices, and a second question about the likeliest few: none did clearly better.
- Reading such commands on the device: players word them too freely.

## Consequences

- Moves in Uckers, Airplane Race, and Tibetan Sho can now be pointed out on the board.
- A command in a race costs slightly more.
- Games whose moves hide a sum or a ranking should state it in `about`.

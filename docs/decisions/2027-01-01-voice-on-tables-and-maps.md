# Voice control names and numbers things on crowded tables and maps

- **Status**: accepted.
- **Date**: 2027-01-01

## Context

Mahjong Solitaire, Spider Solitaire, Rummy 500, Gate and Gorge, Gullmarch, Least Pleased, Muddlebeast, and Sealed Routes are hard to play through a list of described moves. Many cards and tiles look alike, melds are too many to list, places on a map have no visible name, and some turns take several steps. Irregular parcels and identical tiles were also hard to highlight.

## Decision

- A view describes its things once in `cues.table`: names, cards, numbers, holders, road ends, and how to find each on screen. `miniTable()` builds the targets and the cues together.
- One reader on the device matches spoken commands to those things. It understands ranks and suits, runs, numbers, near misses of invented names, and "the left one". Naming only the start of a move opens a step that asks where it goes.
- Numbers are drawn over the board while voice is on. They cover every place or every free tile, so they give nothing away.
- Moves too many to list, such as rummy melds, go through `miniTableAnswer()`. The player names the cards and the game works out the move. No list of good melds is offered.
- Turns built in steps share a draft with the full game, so voice and touch can mix. `DeckBuilder` takes `keep` for this.
- Each thing says how to find it on screen, by id or by label. Alike things pair up in order.

## Consequences

- The cues stay on the device. The model sees at most 40 choices from a crowded table.
- Least Pleased keeps its drawn mini view and adds numbers and direct moves only under `ctx.voice`. `pnpm voice-survey` now reads views as voice control does.
- A command with words the reader doesn't know still goes to the model.

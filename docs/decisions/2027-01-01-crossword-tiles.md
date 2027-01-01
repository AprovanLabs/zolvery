# Crossword tile games

- **Status**: accepted
- **Date**: 2027-01-01

## Context

Zolvery had games that spell words from a rack of letters, but none where players grow a crossword together. Building crosswords from letter tiles is an old idea: Word Making and Word Taking dates from 1877, and Kan-U-Go had players add words crossword-style in 1934. Game mechanics are generally free to use. The names, board layouts, rule text, art, and overall look of commercial games in the genre are not, and their owners enforce them. Hasbro's 2008 complaint against Scrabulous relied on 1948 copyrights in the rules and board, which run through 2043 in the US, and on trade dress. Tournament word lists need licenses.

## Decision

Cloverknot keeps the shared idea of adding words to one crossword and takes everything else from its own design.

- **Name.** An invented name. No commercial game's name appears in the title, description, aliases, or rules.
- **Board.** 11 columns by 12 rows with the corners cut off, sized for a phone. A word is already on it when play starts. Fourteen clovers grow in different places every match. There are no fixed bonus squares, no multipliers, and no marked center.
- **Tiles.** 130 tiles without J, Q, X, or Z, and no blanks. Each player holds eight. Tiles carry no point values.
- **Scoring.** A word scores by its length alone, from 3 points for three letters to 17 for seven. Each clover covered adds 5. Words have 3 to 7 letters.
- **Ending.** Each player gets the same fixed number of turns. The bag never runs out, and leftover letters cost nothing. More clovers breaks a tie.
- **Drawing.** Every rack keeps a playable mix of vowels, the same way for every player whatever the score. Adjusting draws for a player who is behind is left out, since a patent in that area (US 9,669,291) runs to 2034.
- **Words.** About 22,000 words from the English Speller Database, taken from the lists other games here ship, with its notice in `games/cloverknot/LICENSE.md`.
- **Art and text.** The house style and newly written rules.

The parts any such game needs live in the kit, in new modules so that open matches of other games keep running.

- `play/bag.ts` fills bags, deals and refills balanced racks, and swaps letters.
- `play/crossword.ts` describes a board of any shape, judges one play on a shared board or a whole board built freely, reads word lists in two tiers, and finds plays for bots within a fixed amount of work.
- `ui/crossword.tsx` adds `useCrossword` and `CrosswordBoard`. Players tap a square and then letters, tap a letter and then a square, drag, or type. `LetterRack` draws the rack and `Grid` the board.
- `scripts/puzzles/wordlist.ts` builds a word list and its notice for a new game.

## Alternatives

- Keeping letter values and a 15 by 15 board with moved bonuses: closer to the look that has drawn complaints, and cramped on a phone.
- One open rack shared by everyone: it allows pass and play, but planning a word while others think is much of the appeal, and four players would exhaust one rack.
- Playing until the bag is empty: matches run long and unevenly, which suits neither short sessions nor turns taken hours apart.

## Consequences

- A game where each player builds a crossword of their own can reuse the same kit with `line: false` and `check`.
- Changes to Cloverknot should keep its distance from commercial games: no letter values, multipliers, fixed bonus layouts, or borrowed names.
- This is an engineering judgment and no substitute for legal advice.

# Creative entries are judged in sealed rounds

- **Status**: accepted. Extends [0014](0014-voting-rounds-and-entries.md) and [daily games without an account](2026-12-31-daily-games-without-an-account.md).
- **Date**: 2026-12-31

## Context

Vote boards ranked by a plain average or sum, showed standings and names while voting went on, let voters change votes, and ranked the game's own examples. Entries could be any JSON, and each game had to screen its own text. Games where players try each other's work, such as riddles or puzzles, had no way to reach that work inside a match.

## Decision

A vote board names a `style`: `pick` a favorite, `rate` with labels, `split` between two answers, or `play` entries inside the match. Boards without a style keep their old behavior.

- Each period is a round. Judging runs during the period and 12 hours after it by default, or only after it. Standings and names stay sealed until judging closes. Without a day, a board shows its latest results.
- The server deals each voter a batch, least judged first, and keeps it until used. Only dealt entries take votes, and votes are final. The first votes of a visit go to the last round's entries that still need them. Anyone may judge once entries have closed.
- Entries rank by an average that starts with three middling votes. A pick stores 1 for the chosen entry and 0 for the others. Split entries rank by closeness to an even split, and a voter sees the split after answering. Examples fill gaps and never rank.
- Rounds under five ranked entries are a gallery without ranks. Up to 30, three places are numbered. Beyond that, ten are, and other authors get a private note.
- Entries have a fixed set of fields, including a drawing and a `Scene` of shapes that may move. The app draws them. The engine refuses a finishing move whose entry holds a link, a long number, or unfit words.
- `deal` puts other players' entries, with a secret only the rules read, into ranked matches. `personal` gives each player their own chance in a daily match. Guests are dealt examples only.
- A finish writes its entry, prompt, examples, and judgments in one statement. Judgments wait in that table and are counted before anyone next reads the board.
- An entry made as a guest is kept through sign-in. The next `POST /api/matches` for that game, which requires `game.rank` and so accepted terms, enters it. A match that left no entry gives its attempt back.

## Alternatives

- Changing every vote board: published games by makers rely on the old rules and free-form entries.
- Letting games draw their own ballots: entries would run game code wherever they appear, and moderation and previews couldn't read them.
- Counting judgments inside the finishing transaction: it would pass the statement limit for a finish.

## Consequences

- Changing a board's style starts it over on publish. Poetry Slam moved to a new board id.
- An entry from a match that ends after judging closed is dropped.
- A guest who signs in and never returns to the game that day doesn't enter.

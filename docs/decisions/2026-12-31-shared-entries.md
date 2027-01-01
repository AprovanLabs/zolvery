# Judged entries can be shared, shown off, and tried outside their round

- **Status**: accepted. Extends [judged rounds](2026-12-31-judged-rounds.md) and [top five places](0096-top-five-places.md).
- **Date**: 2026-12-31

## Context

People share creative entries out of pride in their own, delight at someone else's, or to challenge a friend. Judged entries lived only inside their round, and a link to a leaderboard could show a place but not the entry. Letting friends vote through such a link would reward whoever has the largest group chat.

## Decision

Every entry a player makes on a judged board has a page at `/e/:link`, with a preview picture drawn on the server. Nothing done from that page or in a showcase changes a ranking.

- An author's link adds a random key to the entry's id. While the round is sealed, only that link opens the entry, and it shows the author's name. Once results are out, the plain id works too, so anyone can share an entry from the results. Authors are offered a share button after entering and again with results.
- The page has one main action: make an entry of your own, or try this one when it can be played. Anyone, with or without an account, may like it. Only the author sees how many did. A place appears only when it is numbered or in the top half.
- A board's `votes.showcase` shows that many of the best entries from the last 14 finished rounds after the player's turn, the best of each round first. Split entries there and on their page can be answered once, after which the split shows.
- A challenge plays one dealt entry in a match of its own. It is stored as a replay in the `challenge` series, keyed by the entry's id, so it is unranked, uses no daily attempt, and reopens when asked for again. It borrows the content of the entry's day. Guests may play challenges. Hiding the entry discards them.
- Playable entries show only their `preview` until the viewer has played them. Link previews always use the `preview` and never the split.
- Likes, late answers, and arrivals through an author's link are kept in `board_reactions`. Once a round has 30 entries, people who arrived through an author's link aren't dealt that author's entries. A browser remembers the links it opened, so this holds for visitors who had no id yet.
- Share links carry `?ref=entry|result|fan`. The server keeps a daily total of visits for each game and kind, which moderators see. Only an author's keyed link counts as theirs.
- Moving scenes in entries wait until they are scrolled into view.

## Alternatives

- Counting friends' votes: the ranking would measure reach.
- Sealing shared entries until results: the moment after entering is when authors most want to share, and votes count only on ballots the server dealt.
- A combined picture of a day's best entries for posting outside Zolvery: that needs permission in the terms and a review step first.
- A new kind of match for challenges: replays already run daily content unranked.

## Consequences

- Entries made before this change have no key, so they can be shared only once their results are out.
- Someone who arrived through an author's link still judges that author in rounds under 30 entries.
- A game with `deal` must end after its one entry when `challenge` is true, and should give entries a `preview` when the whole entry would spoil them.
- Anyone can inflate arrival totals within the rate limits, so they are a rough guide.

# Latest game has one icon that looks like no game

- **Status**: accepted.
- **Date**: 2027-01-01

## Context

The Latest game entry in a widget's list already had a fixed icon, but it was drawn like a game's: ink and colored pieces on a white tile. A player took it for the icon of a game they had played earlier. Answers for the entry also carried the icon of whichever game was shown. Separately, only watches were told which listed matches wait on the player.

## Decision

- The Latest game tile is a clock inside a circling arrow on the brand blue. Every game's tile stays white, so the entry stands apart in any picker.
- Answers for `_latest` carry the same icon. `game.name` and `game.path` still describe the match shown.
- `strong: true` marks each listed match where it is the player's turn, for every client at level 2. A widget can use it to point from a computer game to a waiting match.

## Alternatives

- Another drawing on white: it would still read as one more game.
- A black tile: it fades into a dark widget.
- Leaving out `section` on short lists, so that installed iOS widgets show matches and computer games on one page: computer games would lose the heading that tells them from matches.

## Consequences

- Tiles are named by their contents, so installed widgets pick up the new icon without a release.
- Clients released before this ignore `strong` on phones.

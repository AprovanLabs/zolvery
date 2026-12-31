# Room for a game's title on phones

- **Status**: accepted
- **Date**: 2026-12-31

## Context

[0076](0076-one-dialog-for-the-top-bar.md) keeps every action in the top bar at every width. With the [sound switch](2026-12-31-game-sounds.md), a match showed up to seven icons there, which left a 360px phone about 76px for the game's name.

## Decision

On screens up to 600px wide, the top bar of a match or table keeps Rules, the sound switch, the match's own action such as Restart or Forfeit, and one More button. More opens the shared dialog with Favorite, Share, and Feedback in a labeled row above the scores and details. Players, which changes an [in-person group](2026-12-31-in-person-groups.md) between turns, leads that row. This replaces that one rule of 0076. Wider screens, the setup screen, which names the game in its body, and the rail of a phone held [sideways](0101-game-orientation.md), which shows no name, keep every action in the bar.

Where the name would have less than about 140px beside the game's icon, the icon gives way.

`useFolded` in `apps/web/src/app/ui.tsx` holds the folded actions. They stay mounted while the dialog is closed, so an action that opens its own dialog replaces More with it, and unsent feedback survives.

## Alternatives

- A second row of actions: it takes height from the game.
- A separate menu beside Scores: one more icon, or Restart moved out of reach.
- A separate menu holding Scores as an entry: scores would take two taps.

## Consequences

- A 360px phone gives the name 140px, and the sound switch stays one tap away.
- Scores sit behind the More icon on phones during a match.
- An alert `Toast` shows inside the open dialog, so a failed favorite is seen there.

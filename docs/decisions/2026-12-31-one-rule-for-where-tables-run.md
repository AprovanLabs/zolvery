# One rule for where live casual tables run

- **Status**: accepted. Supersedes [0046](0046-server-hosted-games.md) and what [0049](0049-hidden-role-games.md), [0065](0065-device-run-matches.md), and [0099](0099-carrying-on-and-kept-drafts.md) say about `serverHosted`.
- **Date**: 2026-12-31

## Context

[0046](0046-server-hosted-games.md) let a game declare `serverHosted: true` to keep its table matches on the server. Hidden-role, hidden-piece, and party games used it. Once paid plans are on ([0065](0065-device-run-matches.md)), those games gave everyone the server-run play that is otherwise a paid perk, and spent free hosts' daily allowance of server-run matches. Keeping hidden state off players' devices is worth paying for, and free casual play is among people who trust each other.

## Decision

Every turn-based game follows the same rule at live casual tables. By default one player's device runs the match. While paid plans are off, the host may turn that off. While they are on, server hosting is the existing `table.private` perk. Games no longer choose, and `allowsDirect()` is gone.

`serverHosted` is ignored. It stays in `GameDef` as deprecated, so source written with it still builds, and `normalizeManifest` drops it from manifests and from rules compiled earlier. Built-in games no longer declare it.

Where a game hides something, the offer of a plan says that Zolvery would keep that private, and the plans page names it.

`carryOn` ([0099](0099-carrying-on-and-kept-drafts.md)) needs a `view` and online tables, as before, and works wherever the match runs. The server still keeps the time. When a device runs the match, the server relays `~carryOn` to it as it relays other moves. The device takes that move only from the server and only for the point the server saw. A refereed match accepts the commit only against that relay. In a match devices run alone, the host's `answer` carries its report, so the player who asked sees the match moved on.

## Alternatives

- Keeping `serverHosted` while paid plans are off: two rules for one question, and a flag that would stop meaning anything at launch.
- Rejecting `serverHosted`: published games and their source would break on the next build.
- Allowing `carryOn` in games without a `view`: devices that check moves couldn't tell whether the server had allowed it.
- Letting the hosting device keep the time for `carryOn`: a second clock, and a second way to ask.

## Consequences

- At a live casual table of any game with hidden state, the player whose device runs it could read that state. Players are told so before they open or join.
- Ranked and unhurried tables still run on the server. Tables opened earlier keep the `direct` they stored, so they stay on the server while paid plans are off.
- A table whose messages pass through the server gets room to forward one of the largest views to each guest at once, as when a drawing game reveals everything.
- The engine's compiled rules changed, so open matches of built-in games close once when this ships. Daily attempts they used come back.

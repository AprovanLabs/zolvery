# 0016. Reserved AI spending and reversible moderation

- **Status**: accepted
- **Date**: 2026-12-30

## Context

Makers want help changing games and a sense of how they are doing. Players need protection from harmful games, entries, and people. The server has a small budget for both money and memory.

## Decision

AI help sits behind a provider interface and is off without a key. Before every call the server reserves the call's worst-case cost in SQLite against one shared cap of at most $2 a day. Unknown costs count in full. The model only proposes, proposals pass the publish checks, and the maker accepts them.

Moderation hides and never deletes. Each owning feature keeps its own hidden state, and the moderation feature keeps reports and an index of what is hidden. Hidden players are restricted through `can()`. Example entries from a game (ADR 0014) can be reported and hidden like any other, and are recorded without a player.

Blocking filters what the blocker sees. At online tables it works in both directions, and the blocker leaves any table the two share. A match ended this way, or by hiding a player, has no result.

A board whose scoring changed incompatibly, such as a flipped `order`, starts fresh on its own when the new version goes live.

Practice stats are anonymous counts from browsers.

## Alternatives

- Counting cost after a call: concurrent calls or a crash could pass the cap.
- Letting the model edit drafts directly: a bad answer would reach the maker's work.
- Removing the blocked player from a table: anyone could evict a host.
- Treating a block as a forfeit: it would punish the blocker or reward the other player.
- Refusing to publish a changed board: makers would have to reset every board.

## Consequences

- Proposals in memory are lost on restart, and their reservations are charged.
- Restoring a backup from earlier in the day forgets spending since then. A credit limit on the provider key covers that.
- A blocked player can infer a block at a table.
- Restarting one board keeps every open match of that game off all boards.
- Custom rankings must exclude hidden players themselves.

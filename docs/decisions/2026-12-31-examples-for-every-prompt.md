# Every prompt brings enough examples, judged unmarked

- **Status**: accepted. Extends [judged rounds](2026-12-31-judged-rounds.md).
- **Date**: 2026-12-31

## Context

Most creative games brought three to five examples for each prompt. The first player of a round often got one or two votes, and each example on the ballot was labeled "Example".

## Decision

- Every built-in vote game brings enough examples for each prompt to fill a lone player's deal, or one sitting of votes with at least six examples. `scripts/content/examples.test.ts` checks every prompt and fails on a short, invalid, or repeated set.
- Examples are written ahead of time and kept in the repository, or made by a game's generator. They vary in style and quality, as players' entries do.
- A sitting asks for three votes. Players may keep going afterward.
- Ballots, their menus, and dealt entries inside a match show examples like any other entry. `Dealt.example` stays for the rules to read.
- Examples still never rank. Results and moderation keep naming them as examples.

## Alternatives

- Generating examples with a model at run time: it costs money for every round and needs review.
- Requiring examples in the engine: makers' games may reasonably ship with few or none.

## Consequences

- A voter can't tell a house entry from a player's while judging.
- Changing a game's examples changes its compiled rules, which closes its open matches.

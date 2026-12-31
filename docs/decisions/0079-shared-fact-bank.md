# 0079. A shared fact bank for trivia

- **Status**: accepted
- **Date**: 2026-12-31

## Context

Each trivia game kept its facts in its own files. Few recorded where a fact came from or whether anyone had checked it, and many Rough Guess figures were written from memory under the name of a publisher nobody had consulted. The games also held only a few months of content.

## Decision

`scripts/puzzles/facts` holds one bank of facts. Every fact has a stable id, a source and link, a license, the day it was checked, a difficulty, and a review status. Facts live in JSON Lines files under `bank/`, and people's decisions live apart in `review.txt`, so gathering again never loses them.

The generators of Name the Year, Rough Guess, and Mark the Map read their built-in content from the bank. Collections that must stay where they are, such as Either Side's compiled list, appear through `readBank()` in the same shape, marked unchecked where nobody verified them.

New facts come from open data: Wikidata, the World Bank, GeoNames, NASA, and the US Census. Scripts drop conflicting or vague values and confirm each Wikidata or GeoNames fact against its Wikipedia article. Wording comes from our own templates and CC0 descriptions. Wikipedia text is read only to check.

`pnpm puzzles facts batch` drafts a quarter of puzzles for review through [0077](0077-reviewed-puzzle-supply.md). A draft carries the id of its fact, and later batches skip ids earlier ones took. Drafts may also carry a `band`, a second way for `pickDay()` to mix a day, which Name the Year uses to keep older and newer events together.

## Alternatives

- The live AI generator: it checks its own work and gives no source a reviewer can open.
- Public trivia sets: unclear or share-alike licenses, and mostly multiple choice.
- Copying every existing collection into the bank: Either Side compiles its list into the game, and two copies would drift.

## Consequences

- Rough Guess figures each have a recorded source and the evidence a script looks for there.
- Templates limit the variety of new questions. Adding a kind of question means adding a set or a template.
- A script's check is weaker than a person's. New puzzles still wait for review.

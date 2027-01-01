# Keep mini code out of compiled rules

- **Status**: accepted. Extends [mini mode](2027-01-01-mini-mode.md).
- **Date**: 2027-01-01

## Context

`mini.ts` is compiled beside the rules so that editing it leaves open matches running. The compiler still read every file of a game to choose which kit names to offer esbuild ([Compile only the kit modules a game imports](2026-12-31-compile-only-imported-kit-modules.md)). A name imported only by `mini.ts`, such as `MINI_SUITS`, could change the order of kit modules in the rules. The rules behaved the same, but their digest changed, and `carryOver()` left those games' matches behind. Every rules build was also offered `createMini`.

## Decision

- A rules build chooses its kit names from the game's files without `mini.ts`, and ignores that file when looking for `realtime`.
- Kit names defined under `packages/kit/src/mini/` are never offered to a rules build. Rules that import one fail to compile. Summaries, mini views, and tests still get them.

## Alternatives

- Sorting the kit modules in a fixed order: it would change nearly every game's digest once, and games that reach the kit through `import * as kit` would still pick up names from `mini.ts`.
- Offering mini helpers to rules that import them directly: editing those helpers would then change such a game's digest.

## Consequences

- Adding or editing `mini.ts`, or changing kit code in `src/mini/`, leaves every rules digest alone. `packages/kit/src/compile/mini.test.ts` holds that.
- Eleven games return once to the digest they had before they got a mini view. No other game changes.
- A separate file used only by `mini.ts` still counts, so keep such code in `mini.ts`.

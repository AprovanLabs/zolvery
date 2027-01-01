# Compile only the kit modules a game imports

- **Status**: accepted
- **Date**: 2026-12-31

## Context

[0010](0010-editor-and-publishing.md) limits esbuild to 40 MB, and a test fails when the largest built-in game passes 30 MB. The kit's rules code was prebuilt as one module, so every compile parsed all of it. As that code doubled from about 145 KB to 305 KB, compiling Chess grew from 23 MB to 29 MB, and Mini Golf passed 30 MB.

## Decision

`buildKit` keeps the kit as one ES module per source file, with a table from each exported name to the file that defines it. A compile reads the names in the game's `import { … } from 'zolvery'` clauses and gives esbuild a module that re-exports only those. Tests get the same treatment for `vitest`, `zolvery/test`, and `zolvery/runtime`.

Reading the source only saves memory. When a game reaches the kit another way, such as `import * as kit` or `require()`, or when esbuild reports a missing export, the build gets every name.

## Alternatives

- Raising the limit: it would take memory from the rest of the 200 MB container and only delay the problem.
- Separate import paths per family of helpers: [0023](0023-shared-game-kit.md) turned these down, and games would have to change.
- Minifying the single module: it saves a little once and makes stack traces unreadable.

## Consequences

- The heaviest built-in games now peak between 23 and 25 MB, and Chess near 21 MB. Helpers a game doesn't import cost its compile nothing.
- Compiled rules are a little smaller, because unused code inside modules a game skips is gone.
- The compiled rules of built-in games changed, so their open matches close once when this ships. Daily attempts they used come back.

# Give every build only the kit names a game mentions

- **Status**: accepted
- **Date**: 2027-01-01

## Context

[Compile only the kit modules a game imports](2026-12-31-compile-only-imported-kit-modules.md) fell back to the whole kit when a game reached it another way, such as `import * as kit` or `require()`, or when reading its imports missed a name. `require('zolvery')` then put all of the kit's rules code in the bundle. With the terrain, maze, and river generators that code neared the 384 KB limit of [0073](0073-game-size-and-data.md), and one more generator took it past. The same fallback also made esbuild parse the whole kit, which is what the earlier decision set out to avoid.

## Decision

No build gets the whole kit. Where the fallback used to offer every name, it offers each name that appears anywhere in the game's code, with escaped characters read back. That covers `kit.grid`, `kit['grid']`, `const { grid } = require('zolvery')`, and any import the first reading missed. Tests follow the same path.

The 384 KB limit stays. The sandbox parses rules on every call, and built-in games with named imports still fit: the median is 95 KB and the largest, which carry their own word lists, are near 280 KB.

## Alternatives

- Raising the limit: every game could then carry more code into each rules call, and the kit would outgrow the new limit in turn.
- Leaving generators out of the fallback: those names would go missing even when a game asks for them plainly, and the rest of the kit keeps growing.
- Refusing `import * as kit` and `require()`: games that worked would stop working for no gain.

## Consequences

- A bundle's size follows what a game uses, however large the kit grows. A test adds a kit module larger than the limit to hold that.
- Games with named imports compile to the same bytes, so open matches are untouched.
- A kit name that rules look up only at run time, as in `kit[name]`, or find by listing the whole module, may be missing. Write the name out. Views still get the whole kit from the frame.

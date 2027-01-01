# Give each frame only the kit its view uses

- **Status**: accepted
- **Date**: 2027-01-01

## Context

Every game frame carried the whole kit: 782 KB of runtime and 339 KB of styles. The median frame was 1,153 KB, and a typical game added about 30 KB of its own. Players download all of it for each game, and it took most of the 1,536 KB a maker's frame may use. [Sending files through reused buffers](2027-01-01-send-files-through-reused-buffers.md) bounded the server's memory, and the frames stayed as large. Rules already got only what a game uses ([Compile only the kit modules a game imports](2026-12-31-compile-only-imported-kit-modules.md), [Give every build only the kit names a game mentions](2027-01-01-kit-names-a-game-mentions.md)).

## Decision

`buildKit` prebuilds the frame runtime as pieces. It splits each kit file into its declarations, works out which exports reach each one, and bundles together the declarations the same exports reach. A variable that changes stays in one piece with the code that reads or writes it. The styles are kept as separate rules, each with the `z-` classes it can't match without.

A view's compile follows the same steps as the rules: the names in its imports, then every name its code mentions. esbuild gets a stand-in for each of those names, so the built view shows exactly which ones survive. `packGame` then joins the pieces behind them and the style rules for the classes those pieces or the game's files name.

When the use can't be told, the frame gets the whole kit. That covers `require()`, looking a name up at run time, listing the module, and reaching for the frame's own globals. A game that puts a `z-` class together at run time gets every style.

## Alternatives

- Bundling a runtime for each game: esbuild would parse the whole kit on every compile, which the server's 40 MB limit rules out.
- One piece per file: files mix small helpers with large ones, and the median runtime stayed near 460 KB.
- A few fixed bundles by kind of game: most games mix kinds, and someone would have to keep the bundles up.
- One shared kit file for all frames: frames allow only hashed inline scripts and no network, so this needs a change to Patchwork.

## Consequences

- The median frame is 589 KB, down from 1,153 KB, and the largest 807 KB, down from 1,346 KB. Compressed with gzip it is 275 KB, down from 476 KB. Under the smoke load at half a CPU, the server's peak memory stayed near 110 MiB, as it was with reused buffers alone.
- Compiling costs what it did, since the server only joins strings. `buildKit` takes about a second longer and loads TypeScript, which the server never does.
- A frame with the whole kit is about 2% larger than before.
- Kit code writes its class names out in full, and a test holds it to that. Kit modules keep their top level free of side effects, as `package.json` already declares.
- Compiled rules are unchanged, so `carryOver()` keeps open matches when every built-in game gets a new version.

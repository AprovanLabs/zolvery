# Give test builds only the kit declarations they reach

- **Status**: accepted
- **Date**: 2027-01-01

## Context

[Compile only the kit modules a game imports](2026-12-31-compile-only-imported-kit-modules.md) chooses whole files. For tests that choice had stopped working. The test runner imported `attachData` from `runtime/rules.ts`, and `play()` and `directRules()` referred to the checks for widgets and mini views. Those checks imported through `mini/index.ts`, so every test build parsed the host runtime and each new mini helper with everything behind it. Once the kit passed 3 MB, a test build took about 360 KB of kit code and esbuild peaked near 30 MB, the point where the headroom test fails. Several games already passed it.

## Decision

`buildKit` cuts the test harness into declarations with the splitter that frames use, and points each import at the file that defines the name. A test build joins only the declarations its imports reach. Its entry offers only `runTests`.

`play()` runs matches through `plainRules`, which has no path to summaries, widgets, or mini views. `directRules()` adds those on top. A test build carries the code behind `m.mini()` and `m.widget()` only when the game's code mentions `mini` or `widget`.

Rules keep whole files, so their compiled bytes and digests stay the same. The 40 MB limit stays.

## Alternatives

- Raising the limit: the 200 MB container has little to spare, and test builds would keep growing with the kit.
- Moving `attachData` to a file of its own: it helps only tests that never call `play()`.
- Collecting garbage sooner in esbuild: it saved 1 to 2 MB and made builds up to three times slower.

## Consequences

- Across the catalog, test builds parse about a third of the kit code they did. Muddlebeast's peak fell from about 29 MB to 24 MB, which is now its rules build. Kit code a test doesn't reach costs it nothing.
- A test that reaches `m.mini()` or `m.widget()` only through a computed name gets an error asking it to write the name out.
- A kit module that can't be cut, such as one with `import * as`, returns the harness to whole files. A test in `compile.test.ts` fails when that happens.

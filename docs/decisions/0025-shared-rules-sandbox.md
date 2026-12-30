# 0025. Shared packages as vendored tarballs, starting with the rules sandbox

- **Status**: accepted. Amends [0002](0002-deterministic-sandbox.md) and [0018](0018-metered-builtins-and-abuse-limits.md).
- **Date**: 2026-12-30

## Context

The deterministic sandbox moved to AprovanLabs/aprovan as `@aprovan/rules-sandbox`, together with the supervised worker and its queue. Patchwork's frame will follow the same way. These packages are released as GitHub tarballs until npm publishing works, and pnpm 9 records no integrity hash for a tarball URL.

## Decision

`@aprovan/rules-sandbox` replaces `packages/sandbox`, the worker transport in `zolvery/runtime`, and the server's rules queue. Zolvery keeps its own `Executor` and `ExecError`, and turns the sandbox's failures into `ExecError` where the server and the browser create their workers. `zolvery/runtime`, which game tests import, doesn't depend on the package.

Shared packages that aren't on npm are committed to `vendor/` as built tarballs. One pnpm override pins each for the whole workspace, so the lockfile holds an integrity hash. `vendor/packages.json` records the source and SHA-256, `pnpm vendor` adds or replaces one, and a test checks the hashes offline.

The package halves the stack to 128 KiB, where Chromium workers and Node agree, and refuses data nested deeper than 256 levels. Results of runs that finish are unchanged, so `RUNTIME_VERSION` stays.

## Alternatives

- Depending on the release URL: no integrity hash under pnpm 9.
- Downloading and verifying the tarball in a build step: installs would need another step and network access.
- Upgrading pnpm: a wider change than this needs, and it wouldn't cover builds from a pinned commit.
- Re-exporting the package's error from `zolvery/runtime`: host code would enter the test harness and the editor's type declarations.

## Consequences

- The container build copies `vendor/` before fetching dependencies.
- `zolvery/runtime` no longer exports the worker transport (`serveExecutor`, `remoteExecutor`, `superviseWorker`).
- The browser's rules queue is bounded at 256 waiting calls and 60 seconds.
- A game that recursed more than about 500 calls deep now fails.
- When a package reaches npm, its tarball and override are removed.

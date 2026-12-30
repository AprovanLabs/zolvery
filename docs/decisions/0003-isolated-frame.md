# 0003. Game views in an isolated, immutable frame

- **Status**: accepted
- **Date**: 2026-12-30

## Context

A game's view is untrusted code shown inside the app.

## Decision

Views render in an iframe with `sandbox="allow-scripts"`. Each version is one self-contained document whose content security policy denies the network and pins its scripts by hash, so it can be cached forever. It may be served from a separate origin. The host page's `frame-src` stops navigation. The bridge is Patchwork's `call(namespace, operation, args)`, limited to `match.move`.

`packages/frame` follows the `/frame` and `/host` interface proposed for `@aprovan/patchwork`. Only `packages/kit/src/compile/pack.ts` and `apps/web/src/app/GameFrame.tsx` use it.

## Alternatives

- Rendering game components in the app's own page: exposes sessions and the API.
- Per-request nonces: documents could not be cached or served offline.

## Consequences

- `packages/frame` and its tests are adapted from the strict frame Aprovan plans to upstream, under the MIT notice in `packages/frame/LICENSE`.
- When Patchwork ships this interface, replace `packages/frame` and delete it. `e2e/isolation.spec.ts` is the acceptance test.
- Editor previews use the same frame with draft code.
- Each document carries its own copy of React and the kit, about 400 KB.

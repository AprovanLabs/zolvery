# @zolvery/sandbox

Runs untrusted JavaScript functions synchronously and deterministically, within fixed limits. It works in Node and in browsers.

```ts
import { createSandbox } from '@zolvery/sandbox';

const sandbox = await createSandbox({ limits: { ticks: 500 } });
const next = await sandbox.run('(state, move) => ({ n: state.n + move })', [{ n: 1 }, 2]);
// { n: 3 }
```

A program is a classic script whose completion value is a function. Arguments and the result cross the boundary as JSON, and `undefined` comes back as `null`.

## Guarantees

- Each run gets a fresh engine instance. Nothing survives between runs.
- The program has no I/O, clock, or randomness. `Date`, `Promise`, `WeakRef`, `performance`, and `SharedArrayBuffer` are absent, and `Math.random` throws. Pass any seed or time as an argument.
- The same program, arguments, and limits give the same result or the same failure on the same `ENGINE`. The engine version is pinned.

## Limits

| Limit                       | Default                                               |
| --------------------------- | ----------------------------------------------------- |
| `ticks`                     | 2000 interrupt checks, roughly 10,000 operations each |
| `memoryBytes`               | 32 MiB                                                |
| `stackBytes`                | the engine default                                    |
| `programChars`              | 4 Mi characters                                       |
| `inputChars`, `outputChars` | 2 Mi characters of JSON                               |

`ticks` also bounds the work builtins do between interrupt checks, such as a string search or a walk over a sparse array. `createSandbox` rewrites the engine so that every function call and loop iteration in its WebAssembly spends fuel. A run gets 20 million units plus 250,000 per tick, roughly a second or two at the default. Code heavy on builtins can run out of fuel before ticks. Either limit fails with `budget`, at the same point on every host.

Failures reject with a `SandboxError` whose `kind` is `budget`, `memory`, `size`, `program`, `thrown`, or `engine`.

## Hosting

A run occupies the calling thread until it finishes, so call it from a worker and keep a wall-clock limit there as a backstop. Bundled servers should pass the contents of `quickjs-wasi/quickjs.wasm` as `wasm`. A precompiled `WebAssembly.Module` isn't accepted, because it can't be metered. Browser pages need `'wasm-unsafe-eval'` in their content security policy.

The package depends only on `quickjs-wasi`. Licensed under MIT.

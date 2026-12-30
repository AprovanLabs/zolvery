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

Failures reject with a `SandboxError` whose `kind` is `budget`, `memory`, `size`, `program`, `thrown`, or `engine`.

## Hosting

A run occupies the calling thread until it finishes, so call it from a worker. Bundled servers should pass the contents of `quickjs-wasi/quickjs.wasm` as `wasm`. Browser pages need `'wasm-unsafe-eval'` in their content security policy.

The package depends only on `quickjs-wasi`. Licensed under MIT.

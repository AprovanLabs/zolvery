import { readFile } from 'node:fs/promises';

export const loadWasm = (): Promise<Uint8Array> =>
  readFile(new URL(import.meta.resolve('quickjs-wasi/quickjs.wasm')));

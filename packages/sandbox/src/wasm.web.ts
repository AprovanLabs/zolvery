export const loadWasm = async (): Promise<ArrayBuffer> => {
  const res = await fetch(new URL('quickjs-wasi/quickjs.wasm', import.meta.url));
  if (!res.ok) throw new Error(`Could not load the engine (${res.status})`);
  return res.arrayBuffer();
};

import { type AddressInfo, createServer } from 'node:net';

/** Two origins on one free local port: the app and a separate one for frames. */
export async function splitOrigins() {
  const probe = createServer();
  await new Promise<void>((r) => probe.listen(0, '127.0.0.1', r));
  const { port } = probe.address() as AddressInfo;
  await new Promise((r) => probe.close(r));
  return {
    port,
    env: { ORIGIN: `http://127.0.0.1:${port}`, FRAME_ORIGIN: `http://localhost:${port}` },
  };
}

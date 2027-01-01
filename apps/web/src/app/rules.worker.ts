import { createBytecodeCache, createSandbox, serveWorker } from '@aprovan/rules-sandbox';

// Compiled rules kept between runs. A game takes under 1 MiB. A program too
// large for the cache would be metered differently than on the server.
const bytecodeCache = createBytecodeCache({ maxBytes: 4 * 1024 * 1024 });

serveWorker(self, createSandbox({ bytecodeCache }));

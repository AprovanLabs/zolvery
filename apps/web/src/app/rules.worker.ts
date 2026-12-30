import { createSandbox } from '@zolvery/sandbox';
import { serveExecutor } from 'zolvery/runtime';

serveExecutor(
  { post: (m) => postMessage(m), listen: (h) => addEventListener('message', (e) => h(e.data)) },
  createSandbox(),
);

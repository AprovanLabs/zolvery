import { createSandbox, serveWorker } from '@aprovan/rules-sandbox';

serveWorker(self, createSandbox());

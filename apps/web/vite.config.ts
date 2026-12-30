import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const api = process.env.API ?? 'http://127.0.0.1:3700';

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: '../../dist/web',
    emptyOutDir: true,
    target: 'es2022',
    // The editor's code and type checking load on demand.
    chunkSizeWarningLimit: 4000,
  },
  worker: { format: 'es' },
  // Prebundling rewrites the sandbox's `new URL('quickjs-wasi/quickjs.wasm', ...)`
  // as a relative path, and the dev server then can't find the engine.
  optimizeDeps: {
    exclude: ['@aprovan/rules-sandbox'],
    include: ['@aprovan/rules-sandbox > quickjs-wasi'],
  },
  server: { proxy: { '/api': { target: api, ws: true }, '/g/': api, '/f/': api, '/health': api } },
});

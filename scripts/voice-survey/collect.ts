// Serves built games to a headless browser and gathers samples from each.
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join, resolve, sep } from 'node:path';
import { runInNewContext } from 'node:vm';
import { chromium } from '@playwright/test';
import { build } from 'esbuild';
import { suitsVoice } from 'zolvery/platform';
import { hasMini, hasWidget, type Manifest } from 'zolvery/runtime';
import type { Sample } from './page';

interface Built {
  slug: string;
  version: string;
  manifest: Manifest;
  frameHeaders: Record<string, string>;
  data?: boolean;
}

export interface Collected {
  slug: string;
  name: string;
  samples: Sample[];
  error?: string;
}

const PAGE =
  '<!doctype html><meta charset=utf-8><style>html,body{margin:0;background:#fff}iframe{display:block;border:0;width:100%;height:300px}</style><script src="/page.js"></script>';

export async function collect(
  dist: string,
  only: string[],
  most: number,
  done: (c: Collected) => void,
) {
  const root = resolve(dist, 'games');
  const all = (JSON.parse(readFileSync(join(root, 'index.json'), 'utf8')) as Built[]).filter(
    (g) => {
      if (!suitsVoice(g.manifest) || (only.length && !only.includes(g.slug))) return false;
      const rules = readFileSync(join(root, g.version, 'rules.js'), 'utf8');
      return hasMini(rules) || hasWidget(rules);
    },
  );
  const by = new Map(all.map((g) => [g.version, g]));
  const built = await build({
    entryPoints: ['scripts/voice-survey/page.ts'],
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    logLevel: 'error',
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const script = built.outputFiles[0].text;
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    const send = (type: string, body: string | Buffer, more: Record<string, string> = {}) => {
      res.writeHead(200, { 'content-type': type, ...more });
      res.end(body);
    };
    if (path === '/') return send('text/html', PAGE);
    if (path === '/page.js') return send('text/javascript', script);
    const f = /^\/f\/(\w+)$/.exec(path);
    const g = f && by.get(f[1]);
    if (g)
      return send('text/html', readFileSync(join(root, g.version, 'frame.html')), g.frameHeaders);
    const file = resolve(root, path.slice(3));
    if (path.startsWith('/g/') && file.startsWith(root + sep) && existsSync(file))
      return send(file.endsWith('.json') ? 'application/json' : 'text/plain', readFileSync(file));
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  const browser = await chromium.launch();
  const queue = [...all];
  const work = async () => {
    for (let g = queue.shift(); g; g = queue.shift()) {
      const page = await browser.newPage({ viewport: { width: 400, height: 640 } });
      const c: Collected = { slug: g.slug, name: g.manifest.name, samples: [] };
      try {
        // First-party rules only: this runs them outside the sandbox.
        const programs: ((...a: unknown[]) => unknown)[] = [];
        await page.exposeFunction('runRules', (id: number, p: string, args: string) => {
          if (p) programs[id] = runInNewContext(p, { console, structuredClone });
          return JSON.stringify(programs[id](...JSON.parse(args)) ?? null);
        });
        await page.goto(url);
        const { slug, version, manifest, data } = g;
        let timer: ReturnType<typeof setTimeout> | undefined;
        c.samples = await Promise.race([
          page.evaluate(([game, n]) => (window as any).survey(game, n), [
            { slug, version, manifest, data },
            most,
          ] as const),
          new Promise<never>((_, no) => {
            timer = setTimeout(() => no(new Error('Took too long')), 60_000);
          }),
        ]).finally(() => clearTimeout(timer));
      } catch (e) {
        c.error = (e as Error).message.split('\n')[0];
      }
      await page.close();
      done(c);
    }
  };
  try {
    await Promise.all([0, 1, 2, 3].map(work));
  } finally {
    await browser.close();
    server.close();
  }
}

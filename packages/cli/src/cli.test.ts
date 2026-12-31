import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSandbox } from '@aprovan/rules-sandbox';
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { buildKit, type KitBuild } from 'zolvery/compile';
import { buildTypes } from 'zolvery/maker/types';
import type { Executor } from 'zolvery/runtime';
import { auth, signIn } from '../../../apps/server/src/auth/testing';
import boards from '../../../apps/server/src/boards';
import { testServer } from '../../../apps/server/src/core/testing';
import matches from '../../../apps/server/src/matches';
import publish from '../../../apps/server/src/publish';
import { LISTINGS } from '../../../apps/server/src/publish/service';
import review from '../../../apps/server/src/review';
import { type Io, main } from './cli';

let kit: KitBuild;
let box: Executor;
let types: string;
beforeAll(async () => {
  const src = fileURLToPath(new URL('../../kit/src', import.meta.url));
  [kit, box, types] = await Promise.all([
    buildKit(src),
    createSandbox(),
    buildTypes(src).then(JSON.stringify),
  ]);
}, 30_000);

let root: string;
let io: Io;
let log: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'zolvery-cli-'));
  const dist = join(root, 'dist');
  await mkdir(join(dist, 'web'), { recursive: true });
  await writeFile(join(dist, 'web', 'index.html'), '<p>app</p>');
  await writeFile(join(dist, 'types.json'), types);
  log = '';
  const say = (l: string) => {
    log += `${l}\n`;
  };
  io = {
    cwd: root,
    env: { XDG_CONFIG_HOME: join(root, 'config') },
    tools: { dist, kit: async () => kit, executor: async () => box },
    out: say,
    err: say,
    secret: async () => '',
    open: () => {},
    stopped: async () => {},
  };
});
afterEach(() => rm(root, { recursive: true, force: true }));

const cli = (line: string) => {
  log = '';
  return main(line.split(' '), io);
};
const file = (f: string) => join(root, 'g', f);

it('creates and tests a game', async () => {
  expect(await cli('new g --template blank')).toBe(0);
  expect(await cli('new g')).toBe(1);
  expect(await cli('test g')).toBe(0);
  expect(log).toContain('✓ Builds');
  await writeFile(
    file('game.test.ts'),
    `import { it, expect } from 'vitest'; it('x', () => expect(1).toBe(2));`,
  );
  expect(await cli('test g --json')).toBe(1);
  expect(JSON.parse(log).ok).toBe(false);
  expect(await cli('test nowhere')).toBe(1);
  expect(await cli('nope')).toBe(1);
});

it('gives local editors working types', async () => {
  await cli('new g');
  const ts = (await import('typescript')).default;
  const parsed = ts.getParsedCommandLineOfConfigFile(
    file('tsconfig.json'),
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (d) => {
        throw new Error(String(d.messageText));
      },
    },
  )!;
  const program = ts.createProgram(parsed.fileNames, parsed.options);
  const errors = ts
    .getPreEmitDiagnostics(program)
    .map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
  expect(errors).toEqual([]);
}, 30_000);

it('serves the editor over the folder', async () => {
  await cli('new g --template blank');
  await writeFile(file('notes.docx'), 'keep');
  let url = '';
  let checked = false;
  io.open = (u) => {
    url = u;
  };
  io.stopped = async () => {
    const base = new URL(url).origin;
    const call = async (path: string, body?: unknown) => {
      const r = await fetch(`${base}/api${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { 'content-type': 'application/json', origin: base },
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: r.status, body: await r.json() };
    };
    const home = await fetch(base, { redirect: 'manual' });
    expect(home.headers.get('location')).toBe('/make/local');
    expect((await call('/session')).body.actor.maker).toBe(true);
    const d = (await call('/maker/games/local')).body;
    expect(d).toMatchObject({ local: true, seq: 1 });
    const p = (await call('/maker/games/local/preview', {})).body;
    expect((await fetch(base + p.frame)).status).toBe(200);

    await call('/maker/games/local', { seq: 1, files: { ...d.files, 'rules.md': 'Hi' } });
    expect(await readFile(file('rules.md'), 'utf8')).toBe('Hi');
    await writeFile(file('rules.md'), 'Edited outside');
    expect((await call('/maker/games/local', { seq: 2, files: d.files })).status).toBe(409);
    expect((await call('/maker/games/local')).body.files['rules.md']).toBe('Edited outside');
    await call('/maker/games/local', { seq: 3, files: d.files });
    expect(await readFile(file('notes.docx'), 'utf8')).toBe('keep');

    const foreign = await new Promise((done) => {
      request(`${base}/api/maker/games/local`, { headers: { host: 'evil.test' } }, (r) =>
        done(r.statusCode),
      ).end();
    });
    expect(foreign).toBe(401);
    checked = true;
  };
  expect(await cli('dev g --port 0')).toBe(0);
  expect(checked).toBe(true);
});

it('pushes, publishes, and pulls', async () => {
  const s = await testServer([auth, boards, matches, publish], { executor: box });
  try {
    await writeFile(join(s.app.config.distDir, 'kit.json'), JSON.stringify(kit));
    const me = await signIn(s, 'ada', { maker: true });
    const issue = async (scope: string) =>
      (await s.call('/api/tokens', { scope }, me.headers)).body.token;
    const games = async () => (await s.call('/api/maker/games', undefined, me.headers)).body;

    await cli('new g --template blank');
    expect(await cli('push g')).toBe(1);
    expect(log).toContain('Log in first');

    let token = await issue('drafts');
    io.secret = async () => token;
    expect(await cli('login --server http://example.com')).toBe(1);
    expect(await cli(`login --server ${s.url}`)).toBe(0);
    expect((await stat(join(root, 'config/zolvery/credentials.json'))).mode & 0o777).toBe(0o600);

    expect(await cli('push g')).toBe(0);
    expect(log).toContain('Dry run');
    expect(await games()).toEqual([]);
    expect(await cli('push g --publish --yes')).toBe(1);
    expect(await cli('push g --yes')).toBe(0);
    expect(await games()).toHaveLength(1);
    expect(await cli('push g --yes')).toBe(0);
    expect(log).toContain('Nothing to push');

    token = await issue('publish');
    io.env = { ...io.env, ZOLVERY_SERVER: s.url, ZOLVERY_TOKEN: token };
    expect(await cli('push g --publish --yes --note first')).toBe(0);
    expect(log).toContain('Published version 1');
    const [g] = await games();
    expect(await cli('push g --reset --yes')).toBe(1);
    expect(await cli('push g --publish --reset')).toBe(0);
    expect(log).toContain('reset its leaderboards');
    expect(await cli('push g --publish --reset --yes')).toBe(0);
    expect(log).toContain('leaderboards started fresh');

    const plain = await readFile(file('game.tsx'), 'utf8');
    const ranked = (order: string) =>
      writeFile(
        file('game.tsx'),
        plain.replace(
          'setup:',
          `boards: { b: { title: 'Best', order: '${order}', score: () => 1 } }, setup:`,
        ),
      );
    await ranked('desc');
    expect(await cli('push g --publish --yes')).toBe(0);
    await ranked('asc');
    expect(await cli('push g --publish')).toBe(0);
    expect(log).toContain('Best starts fresh because its order changed.');
    expect(await cli('push g --publish --yes')).toBe(0);
    expect(log).toContain('Best started fresh because its order changed.');

    // An edit made elsewhere is protected.
    const path = `/api/maker/games/${g.id}`;
    const d = (await s.call(path, undefined, me.headers)).body;
    await s.call(path, { seq: d.seq, files: { ...d.files, 'rules.md': 'Remote' } }, me.headers);
    expect(await cli('push g --yes')).toBe(1);
    expect(log).toContain('--force');
    expect(await cli(`pull ${g.id} g`)).toBe(1);
    expect(await cli(`pull ${g.id} g --force`)).toBe(0);
    expect(await readFile(file('rules.md'), 'utf8')).toBe('Remote');
    // Some ids begin with a dash.
    expect(await cli('pull -bcdefghijkl g')).toBe(1);
    expect(log).not.toMatch(/option/i);

    // Pulling never writes through a link.
    await mkdir(join(root, 'h'));
    await symlink(join(root, 'elsewhere'), join(root, 'h', 'game.tsx'));
    expect(await cli(`pull ${g.id} h`)).toBe(1);
    expect(await cli('list')).toBe(0);
    expect(log).toContain(g.id);
  } finally {
    await s.close();
  }
}, 30_000);

it('publishes privately and submits for review', async () => {
  const s = await testServer([auth, boards, matches, publish, review], { executor: box });
  try {
    await writeFile(join(s.app.config.distDir, 'kit.json'), JSON.stringify(kit));
    const me = await signIn(s, 'ada', { maker: true });
    const { token } = (await s.call('/api/tokens', { scope: 'publish' }, me.headers)).body;
    io.env = { ...io.env, ZOLVERY_SERVER: s.url, ZOLVERY_TOKEN: token };
    const write = (extra: string, name = 'Tapper') =>
      writeFile(
        file('game.tsx'),
        `import { Board, Button, defineGame } from 'zolvery';
export const game = defineGame({
  name: '${name}',
  description: 'Tap to win.',
  setup: () => ({ count: 0 }),
  moves: { tap(s) { s.count++; } },
  end: (s) => (s.count >= 3 ? { winners: [0] } : null),
  ${extra}
});
export default function View({ move }) {
  return <Board><Button onClick={() => move('tap')}>Tap</Button></Board>;
}`,
      );
    await mkdir(join(root, 'g'));
    await write('');
    expect(await cli('push g --publish --yes')).toBe(0);
    expect(log).toContain("It's private");
    expect(await cli('list')).toBe(0);
    expect(log).toContain('v1 private');
    expect(await cli('test g --submit')).toBe(1);
    expect(log).toContain('an icon');
    expect(await cli('push g --submit --publish')).toBe(1);

    await writeFile(file('rules.md'), 'Tap three times.');
    await writeFile(
      file('icon.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8"/></svg>',
    );
    expect(await cli('push g --submit')).toBe(0);
    expect(log).toContain('Would submit it for review');
    expect(await cli('push g --submit --yes')).toBe(1);
    expect(log).toContain('/review/submit/');

    await write("bot: () => ['tap'],");
    expect(await cli('push g --submit --yes --note hello')).toBe(0);
    expect(log).toContain('Submitted version 2 for review');
    expect(await cli('push g --submit --yes')).toBe(1);
    expect(log).toContain('already waiting');

    const [g] = (await s.call('/api/maker/games', undefined, me.headers)).body;
    await s.call(`/api/maker/games/${g.id}/withdraw`, {}, me.headers);
    await s.app.services.get(LISTINGS).approve(g.id, 2);
    expect(await cli('push g --submit --yes')).toBe(0);
    expect(log).toContain('already listed');
    await write("bot: () => ['tap'],", 'Tapper Two');
    expect(await cli('push g --publish --yes')).toBe(1);
    expect(log).toContain('Use --submit');
    expect(await cli('push g --submit --yes')).toBe(0);
    expect(log).toContain('Submitted version 3');
  } finally {
    await s.close();
  }
}, 30_000);

import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSandbox } from '@aprovan/rules-sandbox';
import { afterEach, expect, it } from 'vitest';
import { buildKit } from 'zolvery/compile';
import { type Actor, GUEST, type WidgetState } from 'zolvery/platform';
import { auth, signIn } from '../auth/testing';
import boards from '../boards';
import { testServer } from '../core/testing';
import matches from '../matches';
import moderation from '../moderation';
import previews from '../previews';
import publish from '../publish';
import tables from '../tables';
import widgets from '.';

const game = `import { Board, defineGame } from 'zolvery';
export const game = defineGame({
  name: 'Tapper',
  setup: () => ({ count: 0 }),
  moves: { tap(s) { s.count++; } },
  end: (s) => (s.count >= 3 ? { winners: [0] } : null),
});
export default function View() { return <Board />; }`;
const mini = (fail = 'false') => `import { defineMini, miniGrid } from 'zolvery';
export default defineMini({ view: (v) => {
  if (${fail}) throw new Error('Out of taps');
  return {
    parts: [miniGrid(1, 2, (i) => (i ? { text: String(v.count), a11y: v.count + ' taps' } : { text: '+' }))],
    moves: v.count < 3 ? [{ to: 0, move: ['tap'], a11y: 'Tap once' }] : [],
  };
} });`;

let s: Awaited<ReturnType<typeof testServer>> | undefined;
afterEach(() => s?.close());

it('lets only its maker try the mini view of a draft', async () => {
  s = await testServer([auth, boards, matches, publish, moderation, tables, previews, widgets], {
    executor: await createSandbox(),
  });
  const src = fileURLToPath(new URL('../../../../packages/kit/src', import.meta.url));
  await writeFile(join(s.app.config.distDir, 'kit.json'), JSON.stringify(await buildKit(src)));
  const ada = (await signIn(s, 'ada', { name: 'Ada', maker: true })).actor;
  const bob = (await signIn(s, 'bob', { name: 'Bob', maker: true })).actor;
  let who: Actor = ada;
  s.app.identify = () => who;
  const call = s.call;
  const make = async (files: object) => {
    const { id } = (await call('/api/maker/games', { files })).body;
    return { id, ...(await call(`/api/maker/games/${id}/preview`, {})).body };
  };

  expect((await make({ 'game.tsx': game })).mini).toBeUndefined();
  const d = await make({ 'game.tsx': game, 'mini.ts': mini() });
  expect(d.mini).toContain(`/maker/games/${d.id}/mini/`);
  const tap = (body: object = {}) => call(`/api${d.mini}`, body);

  const first = (await tap()).body as WidgetState;
  expect(first.game).toMatchObject({ name: 'Tapper', path: '' });
  const spots = first.stage!.spots;
  expect(spots.some((p) => p.open !== undefined)).toBe(false);
  const cell = spots.find((p) => p.label.includes('Tap once'))!.cell;
  const next = (await tap({ token: first.token, cell })).body as WidgetState;
  expect(next.stage!.spots.map((p) => p.label).join()).toContain('1 taps');
  expect((await tap({ cell: 'x' })).status).toBe(400);

  // The kept rules are no frame, and belong to this draft alone.
  const key = d.mini.split('/').at(-1);
  expect((await fetch(`${s.url}/f/rules-${key}`)).status).toBe(404);
  const other = await make({ 'game.tsx': game });
  expect((await call(`/api/maker/games/${other.id}/mini/${key}`, {})).status).toBe(404);
  who = bob;
  expect((await tap()).status).toBe(404);
  who = GUEST;
  expect((await tap()).status).toBe(401);
  who = ada;

  const broken = await make({ 'game.tsx': game, 'mini.ts': mini('v.count > 0') });
  const b = (await call(`/api${broken.mini}`, {})).body as WidgetState;
  const at = b.stage!.spots.find((p) => p.label.includes('Tap once'))!.cell;
  const failed = await call(`/api${broken.mini}`, { token: b.token, cell: at });
  expect(failed.status).toBe(422);
  expect(JSON.stringify(failed.body)).toContain('Out of taps');

  await call(`/api/maker/games/${d.id}/delete`, {});
  expect((await tap()).status).toBe(404);
});

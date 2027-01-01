import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSandbox } from '@aprovan/rules-sandbox';
import { expect, it } from 'vitest';
import { buildKit, type PackedGame } from 'zolvery/compile';
import { recordNatively } from 'zolvery/maker';
import type { CheckReport, TraceUpload } from 'zolvery/platform';
import { fingerprint, sampleConfig, type Trace } from 'zolvery/runtime';
import { auth, signIn } from '../auth/testing';
import boards from '../boards';
import { testServer } from '../core/testing';
import matches from '../matches';
import publish from '../publish';
import { PUBLISHING } from '../publish/service';
import replay from '.';

const files = {
  'game.tsx': `
import { defineGame } from 'zolvery';
export const game = defineGame({
  name: 'Wave',
  setup: () => ({ x: 0 }),
  moves: {},
  realtime: {
    rate: 60,
    maxSteps: 700,
    tick(s, inputs, { step }) { s.x += Math.sin(step) + inputs.length; },
    sample: (s, { step }) => (step % 100 ? null : 1),
  },
});
export default function View() { return null; }`,
};

it('adds the cross-engine check to publishing', async () => {
  const kit = await buildKit(
    fileURLToPath(new URL('../../../../packages/kit/src', import.meta.url)),
  );
  const s = await testServer([auth, boards, matches, publish, replay], {
    executor: await createSandbox(),
  });
  try {
    await writeFile(join(s.app.config.distDir, 'kit.json'), JSON.stringify(kit));
    const ada = (await signIn(s, 'ada', { name: 'Ada', maker: true })).actor;
    const bob = (await signIn(s, 'bob', { name: 'Bob', maker: true })).actor;
    let who = ada;
    s.app.identify = () => who;
    const upload = (t: unknown) => s.call('/api/replay/traces', t);
    const check = async () =>
      ((await s.app.services.get(PUBLISHING).check(ada.id!, files)) as CheckReport).checks.find(
        (c) => c.id === 'replay',
      );

    expect(await check()).toMatchObject({ detail: '700 steps replayed on the server only' });

    const d = (await s.call('/api/maker/games', { files })).body;
    const built = (await s.call(`/api/maker/games/${d.id}/preview`, {})).body as PackedGame;
    const trace: TraceUpload = {
      rules: fingerprint(built.rules),
      recorded: await recordNatively(built, sampleConfig(built.manifest)!),
    };
    expect((await upload({ ...trace, rules: 'x' })).status).toBe(400);
    expect((await upload({ ...trace, recorded: { steps: 0 } })).status).toBe(400);

    // Another maker's trace is never used.
    who = bob;
    await upload({ ...trace, recorded: { error: 'theirs' } });
    who = { ...ada, maker: false };
    expect((await upload(trace)).status).toBe(403);
    who = ada;
    expect(await check()).toMatchObject({ detail: '700 steps replayed on the server only' });

    expect((await upload(trace)).status).toBe(200);
    expect(await check()).toMatchObject({ status: 'pass', detail: '700 steps match' });

    const off = { ...(trace.recorded as Trace), marks: ['0'.repeat(16), '0'.repeat(16)] };
    await upload({ ...trace, recorded: off });
    const r = (await s.call(`/api/maker/games/${d.id}/publish`, { seq: d.seq })).body;
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r.report)).toMatch(/differently/);
  } finally {
    await s.close();
  }
}, 30_000);

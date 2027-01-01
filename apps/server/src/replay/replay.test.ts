import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery/rules';
import { defineFeature } from '../core/app';
import { MATCHES } from '../matches/service';
import { arena } from '../matches/testing';
import { PUBLISHING, type Publishing } from '../publish/service';
import feature from '.';
import { createMeter } from './meter';

const run = defineGame({
  name: 'Run',
  daily: { optional: true, attempts: 2 },
  setup: () => ({ n: 0, over: false }),
  moves: {},
  realtime: {
    rate: 10,
    maxSteps: 1500,
    tick(s, inputs) {
      for (const i of inputs) {
        if (i === 'stop') s.over = true;
        else if (i === 'boom') throw new Error('secret detail');
        else if (i === 1) s.n++;
      }
    },
  },
  end: (s) => (s.over ? { winners: [0], label: `Ran ${s.n}` } : null),
  boards: {
    best: { title: 'Best', score: (s) => s.n },
    fast: { title: 'Fast', score: 'time' },
  },
});
const turns = defineGame({ name: 'Turns', setup: () => ({}), moves: { go() {} } });

const noPublish = defineFeature({
  name: 'publish',
  setup: (app) => app.services.provide(PUBLISHING, { addCheck() {} } as unknown as Publishing),
});

let a: Awaited<ReturnType<typeof arena>>;
beforeEach(async () => {
  a = await arena({ run, turns }, ['ann', 'bob'], [noPublish, feature]);
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await a.close();
});

const tape = {
  steps: 10,
  inputs: [
    [0, 1],
    [4, 1],
    [9, 'stop'],
  ],
};
const start = async (daily = false, who = 'ann') =>
  (await a.as(who)('/matches', { game: 'run', daily })).body;

describe('replay', () => {
  it("checks a visitor's daily run without ranking it", async () => {
    const m = await a.visitor('v', 'run');
    expect(m.observation.run.seed).toBe((await start(true)).observation.run.seed);
    const v = a.as('v');
    expect((await v(`/matches/${m.id}/begin`, {})).status).toBe(200);
    const r = await v(`/matches/${m.id}/replay`, tape);
    expect(r.body).toMatchObject({ status: 'finished', ranked: false, guest: true });
    expect(r.body.today.used).toBe(1);
    expect((await v('/games/run/boards/best')).body.rows).toHaveLength(0);
  });

  it('scores a run from its inputs', async () => {
    const m = await start();
    expect(m.observation.run.seed).toHaveLength(64);
    const ann = a.as('ann');
    expect((await ann(`/matches/${m.id}/begin`, {})).status).toBe(200);
    const r = await ann(`/matches/${m.id}/replay`, tape);
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('finished');
    expect(r.body.ranked).toBe(true);
    expect(r.body.observation.result.label).toBe('Ran 2');
    expect(r.body.observation.run).toBeUndefined();
    expect((await ann('/games/run/boards/best')).body.rows[0].value).toBe(2);
    expect((await ann('/games/run/boards/fast')).body.rows[0].value).toBe(1000);

    expect((await ann(`/matches/${m.id}/replay`, tape)).status).toBe(200);
    expect((await ann(`/matches/${m.id}/replay`, { ...tape, steps: 11 })).status).toBe(409);
    expect(await a.app.services.get(MATCHES).log(m.id)).toEqual([
      { seat: 0, move: ['replay', tape] },
    ]);
  });

  it('refuses runs that could not have been played', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const m = await start();
    const send = (body: unknown, who: string | null = 'ann') =>
      a.as(who)(`/matches/${m.id}/replay`, body);
    expect((await send(tape, null)).status).toBe(401);
    expect((await send(tape, 'bob')).status).toBe(404);
    expect((await send({ score: 100 })).status).toBe(400);
    expect((await send({ steps: 5000, inputs: [] })).status).toBe(400);
    expect((await send({ steps: 5, inputs: [] })).status).toBe(422);
    expect((await send({ steps: 1000, inputs: [[999, 'stop']] })).body.error).toMatch(/sooner/);
    const boom = await send({ steps: 1, inputs: [[0, 'boom']] });
    expect(boom).toEqual({ status: 422, body: { error: "This run couldn't be checked" } });
    const t = (await a.as('ann')('/matches', { game: 'turns' })).body;
    expect((await a.as('ann')(`/matches/${t.id}/replay`, tape)).status).toBe(400);
    expect((await send(tape)).status).toBe(200);
  });

  it('finishes a run that outlived a reset without ranking it', async () => {
    const ann = a.as('ann');
    const matches = a.app.services.get(MATCHES);
    const m = await start(true);
    await ann(`/matches/${m.id}/begin`, {});
    await matches.unrank('run');
    const r = await ann(`/matches/${m.id}/replay`, tape);
    expect(r.body).toMatchObject({ status: 'finished', ranked: false });
    expect(r.body.observation.result.label).toBe('Ran 2');
    expect((await ann('/games/run/boards/best')).body.rows).toEqual([]);

    const again = await start(true);
    await ann(`/matches/${again.id}/begin`, {});
    await matches.unrank('run');
    const next = await start(true);
    expect(next.id).not.toBe(again.id);
    expect([next.ranked, next.today.used]).toEqual([true, 1]);
  });

  it('replays long runs in chunks', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const m = await start();
    vi.setSystemTime(Date.now() + 200_000);
    const r = await a.as('ann')(`/matches/${m.id}/replay`, { steps: 1500, inputs: [[700, 1]] });
    expect(r.body.observation.result.label).toBe("Time's up");
  });

  it('spends a daily attempt once the run begins', async () => {
    const ann = a.as('ann');
    const first = await start(true);
    expect((await start(true)).id).toBe(first.id);
    await ann(`/matches/${first.id}/begin`, {});
    const second = await start(true);
    expect(second.id).not.toBe(first.id);
    expect(second.today.used).toBe(2);
    expect((await ann(`/matches/${first.id}/replay`, tape)).status).toBe(409);
    await ann(`/matches/${second.id}/begin`, {});
    const last = await start(true);
    expect([last.id, last.status]).toEqual([second.id, 'closed']);
    expect(last.observation.run).toBeUndefined();
  });
});

describe('meter', () => {
  const L = { waiting: 2, share: 0.1, burstMs: 100, runMs: 50 };
  it('keeps room for accounts while guests play', async () => {
    let t = 0;
    const meter = createMeter({ ...L, waiting: 4, guests: 1 }, () => t);
    let release!: () => void;
    const held = meter.run('g', () => new Promise<void>((r) => (release = r)), true);
    await expect(meter.run('h', async () => 1, true)).rejects.toMatchObject({ kind: 'busy' });
    await Promise.resolve();
    release();
    await held;
    await meter.run(
      'g',
      async () => {
        t += 60;
      },
      true,
    );
    await expect(meter.run('h', async () => 1, true)).rejects.toMatchObject({ kind: 'busy' });
    expect(await meter.run('a', async () => 1)).toBe(1);
  });
  it('bounds waiting work and CPU', async () => {
    let t = 0;
    const meter = createMeter(L, () => t);
    let release!: () => void;
    const held = meter.run('a', () => new Promise<void>((r) => (release = r)));
    await expect(meter.run('a', async () => 1)).rejects.toMatchObject({ kind: 'busy' });
    const next = meter.run('b', async () => {
      t += 150;
      return 2;
    });
    await expect(meter.run('c', async () => 3)).rejects.toMatchObject({ kind: 'busy' });
    await Promise.resolve();
    release();
    await held;
    expect(await next).toBe(2);
    await expect(meter.run('c', async () => 3)).rejects.toMatchObject({ kind: 'busy' });
    t += 1000;
    expect(await meter.run('c', async () => 3)).toBe(3);
    await expect(
      meter.run('c', async (between) => {
        t += 60;
        between();
      }),
    ).rejects.toMatchObject({ kind: 'budget' });
  });
});

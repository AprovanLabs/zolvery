import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineGame } from 'zolvery';
import { createLocalHost, describeMini, directRules, miniSession } from 'zolvery/runtime';
import type { VoiceAsk, VoiceDecision } from 'zolvery/voice';
import { createControl } from '../control';
import { AREAS, type VoiceArea } from '.';

const game = defineGame({
  name: 'Fleet',
  setup: () => ({ said: [] as unknown[] }),
  turn: () => 0,
  moves: {
    go(s, x: unknown) {
      s.said.push(x);
    },
  },
  end: () => null,
});

const areas = AREAS as VoiceArea[];
const real = areas.slice();
let count = 200;
beforeEach(() => {
  vi.useFakeTimers();
  count = 200;
  areas.splice(0, areas.length, {
    name: 'table',
    choices: () =>
      Array.from({ length: count }, (_, i) => ({
        label: `Launch ship ${i}`,
        text: `Launch ship ${i}`,
        icon: 'move' as const,
        move: ['go', i],
        names: [`launch ship ${i}`],
      })),
  });
});
afterEach(() => {
  vi.useRealTimers();
  areas.splice(0, areas.length, ...real);
});

async function start(...answers: VoiceDecision[]) {
  const rules = directRules(game, undefined, undefined, undefined, {
    voiceOnly: true,
    view: () => ({ moves: [{ to: 'menu', label: 'Skip', move: ['go', 'skip'] }] }),
  });
  const m = await rules.call('describe', {});
  const host = await createLocalHost(rules, m, {
    seed: 'ab'.repeat(32),
    day: '2027-01-01',
    seats: [{ name: 'Ann', bot: null }],
  });
  const session = miniSession(host);
  const asks: VoiceAsk[] = [];
  const c = createControl({
    host,
    game: 'Fleet',
    look: async () => {
      const { frame } = await session.look(rules, m, host.get());
      const seen = describeMini(frame, { names: ['Ann'] });
      return { frame, seen, told: seen };
    },
    session,
    async decide(ask) {
      asks.push(ask);
      return answers.shift() ?? { kind: 'miss' };
    },
    recognizer: null,
    wait: () => 1500,
    once: () => false,
    over: () => false,
    explain: (e) => (e as Error).message,
  });
  c.start();
  await vi.advanceTimersByTimeAsync(0);
  c.hear('send 170 out to sea');
  await vi.advanceTimersByTimeAsync(0);
  return { c, asks };
}

it('asks about a few choices first', async () => {
  const { c, asks } = await start({ kind: 'go', pick: 0 });
  expect(asks.map((a) => a.choices)).toEqual([['Launch ship 170']]);
  expect(c.get()).toMatchObject({ kind: 'go', label: 'Launch ship 170' });
});

it('asks about the full list after a miss', async () => {
  const { c, asks } = await start({ kind: 'miss' }, { kind: 'go', pick: 0 });
  expect(asks.map((a) => a.choices.length)).toEqual([1, 150]);
  expect(c.get()).toMatchObject({ kind: 'go', label: asks[1].choices[0] });
});

it('sends a list that fits whole', async () => {
  count = 150;
  const { asks } = await start();
  expect(asks.map((a) => a.choices.length)).toEqual([150]);
});

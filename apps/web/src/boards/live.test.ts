import { afterEach, expect, it, vi } from 'vitest';
import type { LiveMatch } from 'zolvery/platform';
import { SPEEDS } from 'zolvery/runtime';
import { prefer } from '../app/prefer';
import { liveHost } from './live';

const live = (seq: number, steps: number[] = []): LiveMatch =>
  ({
    id: 'm',
    status: 'open',
    ranked: false,
    observation: { seq, me: 0, seats: [], turn: [0], state: seq, result: null },
    steps: steps.map((s) => ({ seq: s, turn: [1], state: s })),
  }) as unknown as LiveMatch;

afterEach(() => vi.useRealTimers());

it('shows the moves bots made one by one', async () => {
  vi.useFakeTimers();
  prefer({ speed: 'relaxed' });
  const sent: number[] = [];
  const host = liveHost(
    live(0),
    () => {},
    async (_, seq) => {
      sent.push(seq);
      return { ok: true };
    },
  );
  host.update(live(3, [1, 2]));
  expect(host.get().seq).toBe(1);
  host.update(live(3, [1, 2]));
  vi.advanceTimersByTime(SPEEDS.relaxed.ms);
  expect(host.get().seq).toBe(2);
  vi.advanceTimersByTime(SPEEDS.relaxed.ms);
  expect(host.get()).toMatchObject({ seq: 3, turn: [0] });

  // Moving skips ahead.
  host.update(live(6, [4, 5]));
  await host.move(['go']);
  expect(sent).toEqual([6]);

  prefer({ speed: 'fast' });
  host.update(live(9, [7, 8]));
  expect(host.get().seq).toBe(9);
  host.close();
});

import { afterEach, expect, it } from 'vitest';
import { createGuest, defineGame } from 'zolvery/guest';
import { ExecError, sandboxRules } from 'zolvery/runtime';
import { MATCHES } from './service';
import { arena } from './testing';

const duel = defineGame({
  name: 'Duel',
  seats: 2,
  setup: () => ({ turn: 1, hits: [0, 0] }),
  turn: (s) => s.turn,
  moves: {
    hit(s, _, { seat }) {
      s.hits[seat]++;
      s.turn = 1 - seat;
    },
  },
  view: (s, seat) => ({ mine: seat === null ? null : s.hits[seat], turn: s.turn }),
  end: (s) => (s.hits[0] === 2 ? { winners: [0] } : null),
  bot: () => ['hit'],
  boards: { wins: { title: 'Wins', keep: 'sum', score: (_, f) => (f.won ? 1 : 0) } },
});

let a: Awaited<ReturnType<typeof arena>>;
afterEach(() => a.close());

/** Plays a whole match, counting rules runs. */
async function play(mode: 'single' | 'batched' | 'failing') {
  a = await arena({ duel }, ['ann']);
  const END = ';globalThis.__run;';
  const clone = (v: unknown) => JSON.parse(JSON.stringify(v));
  let runs = 0;
  a.app.rules.rules = () =>
    sandboxRules(
      {
        run(program, args) {
          runs++;
          const guest = createGuest(duel);
          if (args.length === 2) return clone(guest(args[0] as any, clone(args[1])));
          if (mode === 'failing') throw new ExecError('budget', 'Too long');
          const tail = program.slice(END.length + 1, -1);
          return clone(
            new Function('globalThis', `return ${tail}`)({ __run: guest })(...clone(args)),
          );
        },
      },
      mode === 'single' ? 'duel' : END,
    );
  const ann = a.as('ann');
  const strip = (m: any) => ({ o: m.observation, steps: m.steps, status: m.status });
  const { body: m } = await ann('/matches', { game: 'duel' });
  const seen = [strip(m)];
  const counts = [runs];
  for (const seq of [1, 3]) {
    runs = 0;
    const r = await ann(`/matches/${m.id}/moves`, { move: ['hit'], seq });
    expect(r.body.ok).toBe(true);
    seen.push(strip(r.body.match));
    counts.push(runs);
  }
  const log = await a.app.services.get(MATCHES).log(m.id);
  const rows = (await ann('/games/duel/boards/wins')).body.total;
  await a.close();
  return { seen, log, rows, counts };
}

it('runs each turn in one rules run with the same outcome', async () => {
  const { counts: was, ...single } = await play('single');
  const { counts, ...batched } = await play('batched');
  expect(batched).toEqual(single);
  expect(single.rows).toBe(1);
  expect(was[1]).toBeGreaterThan(3);
  expect(counts).toEqual([1, 1, 1]);
  const { counts: _, ...failing } = await play('failing');
  expect(failing).toEqual(single);
});

import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import {
  BOT_MOVES,
  createLocalHost,
  type Game,
  type LoggedMove,
  type Match,
  type MatchConfig,
  type Move,
  playBots,
  prepareTurn,
  type Rules,
  resolveSettings,
  seatsFor,
  type TurnPlan,
  thinSteps,
} from '../packages/kit/src/runtime';
import { nativeRules } from '../packages/kit/src/runtime/ahead.testing';

const games = join(import.meta.dirname, '../games');
const slugs = readdirSync(games).filter((d) => existsSync(join(games, d, 'game.tsx')));
const text = (v: unknown) => JSON.stringify(v);

/** Plays a turn the way the server does and records everything it learns. */
async function turn(rules: Rules, plan: TurnPlan) {
  const ready = await prepareTurn(rules, plan);
  const passed: Match[] = [];
  const played: LoggedMove[] = [];
  try {
    let match = plan.match!;
    if (plan.start) match = await ready.call('start', plan.start);
    else {
      const step = await ready.call('move', { match, ...plan.move! });
      if (!step.ok) return { seen: text(step), match, played };
      match = step.match;
      played.push(plan.move!);
    }
    passed.push(match);
    match = await playBots(ready, match, (m, p) => {
      passed.push(m);
      played.push(p);
    });
    const entries = match.result ? await ready.call('entries', { match }).catch(String) : null;
    const views = [];
    for (const m of [...thinSteps(passed.slice(0, -1), 6), match])
      for (const seat of plan.seats!) views.push(await ready.call('view', { match: m, seat }));
    return { seen: text({ passed, played, entries, views }), match, played };
  } catch (e) {
    return { seen: `failed: ${(e as Error).message}`, match: null, played };
  }
}

it.each(slugs)(
  'plays %s the same in one run a turn',
  async (slug) => {
    const { game } = (await import(join(games, slug, 'game.tsx'))) as { game: Game };
    let singles = 0;
    const { rules, plain } = nativeRules(game, (args, batched) => {
      if (!batched && args[0] !== 'describe' && !(args[1] as any).strength) singles++;
    });
    const m = await plain.call('describe', {});
    if (m.realtime) return;
    const n = m.hasBot ? seatsFor(m, 3) : m.seats.min;
    const config: MatchConfig = {
      seed: '5a17c3e9'.repeat(8),
      day: '2026-01-01',
      settings: resolveSettings(m.settings, {}),
      daily: !!m.daily && !m.daily.optional,
      seats: Array.from({ length: n }, (_, i) => ({
        name: `P${i}`,
        bot: i > 0 && m.hasBot ? 'easy' : null,
      })),
    };
    const common = {
      bots: BOT_MOVES,
      seats: m.hasView ? [0, null] : [],
      between: 6,
      entries: true,
    };
    let plan: TurnPlan = { ...common, start: config };
    const log: LoggedMove[] = [];
    let turns = 0;
    let end: Match | null = null;
    const began = Date.now();
    for (; turns < 25 && (turns < 4 || Date.now() - began < 1500); turns++) {
      const was = await turn(plain, plan);
      singles = 0;
      const now = await turn(rules, plan);
      expect(now.seen).toBe(was.seen);
      // Everything the turn asked for came from the one run.
      if (now.match && !plan.start && now.played.length < BOT_MOVES) expect(singles).toBe(0);
      log.push(...now.played);
      if (!now.match || now.match.result) break;
      end = now.match;
      let next: LoggedMove | null = null;
      for (const seat of end.turn.filter((s) => !end!.seats[s].bot)) {
        if (turns === 0) {
          // Bare moves, most of them refused, reach games whose bot finishes at once.
          for (const name of ['no-such-move', ...m.moves.slice(0, 6)]) {
            const probe = { ...common, match: end, move: { seat, move: [name] as Move } };
            expect((await turn(rules, probe)).seen).toBe((await turn(plain, probe)).seen);
          }
        }
        if (!m.hasBot) break;
        const move = await plain
          .call('bot', { match: end, seat, strength: 'easy' })
          .catch(() => null);
        if (move) {
          next = { seat, move };
          break;
        }
      }
      if (!next) break;
      plan = { ...common, match: end, move: next };
    }
    if (log.length > 1) {
      const local = { ...config, daily: false };
      const open = (r: Rules) =>
        createLocalHost(r, m, local, { replay: log, botDelayMs: 1e9, everySeat: true }).then(
          (h) => {
            h.close();
            return text([h.match, h.log, h.get()]);
          },
          (e) => String(e),
        );
      expect(await open(rules)).toBe(await open(plain));
    }
  },
  60_000,
);

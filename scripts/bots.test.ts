// Bots must make legal moves from every seat. A person usually sits first, so
// a bot that only knows how to open the game breaks as soon as someone plays it.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { BOT_STRENGTHS } from 'zolvery/platform';
import {
  deriveSeed,
  directRules,
  type Game,
  type Match,
  type Mini,
  type Move,
  miniMoves,
  type Rules,
  replayBots,
  runMini,
  runWidget,
  type Seat,
  type Seed,
  type Settings,
  type Strength,
  seatsFor,
  type Widget,
  widgetMoves,
} from 'zolvery/runtime';
import type { Summarizer } from '../packages/kit/src/summary';

const games = join(import.meta.dirname, '../games');
const slugs = readdirSync(games).filter((d) => existsSync(join(games, d, 'game.tsx')));
const day = '2027-01-01';
const seeds = Promise.all(Array.from({ length: 16 }, (_, i) => deriveSeed('bots', String(i))));

/** Moves played in each match. */
const MOVES = 40;
/** Openings tried from each seat's first turn. */
const OPENINGS = 6;
/** Random draws each strength answers an opening with. */
const DRAWS = 3;
/** Other settings tried for one game. */
const VARIANTS = 4;

const key = (move: Move) => JSON.stringify(move);

/** Up to `most` items spread evenly over the list. */
const spread = <T>(list: T[], most: number) =>
  list.length <= most
    ? list
    : Array.from({ length: most }, (_, i) => list[Math.floor((i * list.length) / most)]);

/** The move a bot makes here, which the rules must accept. Null when it has none. */
async function answer(rules: Rules, match: Match, seat: Seat, strength: Strength) {
  const where = `${strength} bot, seat ${seat} of ${match.seats.length}, move ${match.seq}`;
  try {
    const move = await rules.call('bot', { match, seat, strength });
    if (!move) return null;
    const step = await rules.call('move', { match, seat, move });
    if (!step.ok) throw new Error(`${key(move)} was refused: ${step.reason}`);
    return step.match;
  } catch (e) {
    throw new Error(`${where}: ${(e as Error).message}`);
  }
}

/** Plays on with every seat's own bot. */
async function playOn(rules: Rules, from: Match, moves: number) {
  let match = from;
  for (let i = 0; i < moves && !match.result; i++) {
    let next: Match | null = null;
    for (const seat of match.turn) {
      next = await answer(rules, match, seat, match.seats[seat].bot!);
      if (next) break;
    }
    expect(next, `No bot had a move at move ${match.seq}`).not.toBeNull();
    match = next!;
  }
  return match;
}

it.each(slugs)(
  'plays the bots of %s from every seat',
  async (slug) => {
    const dir = join(games, slug);
    const load = async (f: string) => (existsSync(join(dir, f)) ? import(join(dir, f)) : {});
    const { game } = (await load('game.tsx')) as { game: Game };
    const rules = directRules(game);
    const m = await rules.call('describe', {});
    if (!m.hasBot || (m.daily && !m.daily.generated && !m.daily.optional)) return;
    const draws = await seeds;
    const daily = m.daily?.optional && !m.daily.generated ? false : undefined;
    const start = (seed: Seed, bots: Strength[], settings?: Settings) =>
      rules.call('start', {
        seed,
        day,
        daily,
        settings,
        seats: bots.map((bot, i) => ({ name: `P${i + 1}`, bot })),
      });
    /** Each strength takes every seat over three rounds. */
    const lineup = (n: number, round: number) =>
      Array.from({ length: n }, (_, i) => BOT_STRENGTHS[(i + round) % BOT_STRENGTHS.length]);
    const usual = seatsFor(m, 2);
    const counts = [...new Set([usual, m.seats.max])];

    if (m.realtime) {
      for (const n of counts)
        for (let round = 0; round < BOT_STRENGTHS.length; round++) {
          const bots = lineup(n, round);
          const steps = Math.min(m.realtime.maxSteps, m.realtime.rate * 5);
          await replayBots(rules, await start(draws[round], bots), steps, bots, steps);
        }
      return;
    }

    for (const n of counts)
      for (let round = 0; round < BOT_STRENGTHS.length; round++)
        await playOn(rules, await start(draws[round], lineup(n, round)), MOVES);
    if (usual < 2) return;

    const variants: Settings[] = Object.entries(m.settings).flatMap(([id, s]) => {
      const values =
        s.type === 'choice'
          ? s.options.map((o) => o.value)
          : s.type === 'toggle'
            ? [!s.default]
            : [s.min, s.max];
      return values.filter((v) => v !== s.default).map((v) => ({ [id]: v }));
    });
    for (const [i, settings] of spread(variants, VARIANTS).entries())
      await playOn(rules, await start(draws[i], lineup(usual, i + 1), settings), MOVES / 2);

    // People open in ways a strong bot wouldn't, so answer a spread of openings.
    const sum = (await load('summary.ts')) as { default?: Summarizer; widget?: Widget };
    const mini = ((await load('mini.ts')) as { default?: Mini }).default;
    const offered = async (match: Match, seat: Seat): Promise<Move[]> => {
      const view = await rules.call('view', { match, seat });
      // Views have tests of their own. Here they only widen the choice of openings.
      try {
        if (mini) return miniMoves(runMini(mini, match, view, seat, { summary: sum.default }));
        if (sum.default && sum.widget)
          return widgetMoves(runWidget(sum.default, sum.widget, match, view, seat));
      } catch {}
      return [];
    };

    let match = await start(draws[3], lineup(usual, 0));
    const opened = new Set<Seat>();
    for (let i = 0; i < MOVES && !match.result && opened.size < usual; i++) {
      const seat = match.turn.find((s) => !opened.has(s)) ?? match.turn[0];
      if (!opened.has(seat)) {
        const options = new Map<string, Move>();
        for (const move of await offered(match, seat)) options.set(key(move), move);
        for (const seed of draws.slice(4)) {
          const move = await rules.call('bot', {
            match: { ...match, seed },
            seat,
            strength: 'easy',
          });
          if (move) options.set(key(move), move);
        }
        // A forced move, such as a roll, comes before the opening.
        if (options.size > 1) opened.add(seat);
        const tried = options.size > 1 ? spread([...options.values()], OPENINGS) : [];
        for (const [j, move] of tried.entries()) {
          const step = await rules.call('move', { match, seat, move }).catch(() => null);
          if (!step?.ok || step.match.result) continue;
          const after = step.match;
          const next = after.turn.find((s) => s !== seat) ?? after.turn[0];
          for (const strength of BOT_STRENGTHS)
            for (let d = 0; d < (strength === 'hard' ? 1 : DRAWS); d++) {
              const seed = draws[(j * DRAWS + d) % draws.length];
              let now = await answer(rules, { ...after, seed }, next, strength);
              // Carry on through moves that lead up to the reply, such as a roll.
              for (let k = 0; k < 2 && now && !now.result && now.turn[0] === next; k++)
                now = await answer(rules, now, next, strength);
            }
        }
      }
      const next = await answer(rules, match, seat, 'easy');
      if (!next) break;
      match = next;
    }
  },
  60_000,
);

// Filming helpers for the trick-taking games of the January batch.
import type { Take } from 'kit';
import { best, type Ev, ev, film, type Shot, tricks } from './cards';

export const hide = (...sels: string[]) => `${sels.join(',')}{display:none!important}`;

/** Seconds between cards, then a rest on the finished trick that ends before it is swept away. */
export const pace = (step: number, rest: number) => (e: Ev) => (e.b.trick.length ? step : rest);

/** The trick that move `e` finished, in games that keep `done`. */
export const closed = (e: Ev) => (e.b.done.length > e.a.done.length ? e.b.done.at(-1) : null);
/** The same, in games that keep `lastTrick`. */
export const finished = (e: Ev) => (e.mv[0] === 'play' && !e.b.trick.length ? e.b.lastTrick : null);

export const cardOf = (t: any[], seat: number): string => t.find((p) => p.seat === seat)?.card;
export const placeOf = (t: any[], seat = 0) => t.findIndex((p) => p.seat === seat);

/** Films a finished trick, starting after a rival's lead. */
export const trick = (get: (e: Ev) => any, f: (t: any[], w: number, mine: string, e: Ev, x: any) => any, post = 0) =>
  tricks(get, (t, w, m, e, x) => f(t, w, m, e, x) || 0, 0, post);

/** Takes for every shot, at a table of four. Finished tricks stay up at the game's usual pace. */
export function table(cfg: any, shots: Record<string, Shot>) {
  const all = { crop: ['.z-seats', '.z-table', '.z-hand'], gap: pace(0.8, 1.5), lead: 0.5, tail: 0.03, len: 0, settle: 3500, ...cfg,
    css: '.z-board{padding-inline:10px!important}' + (cfg.css ?? ''), open: { count: 4, speed: 'relaxed', ...cfg.open } };
  for (const o of Object.values(shots)) if (o.open) o.open = { ...all.open, ...o.open };
  const shot = film(all);
  const takes: Record<string, Take> = Object.fromEntries(Object.entries(shots).map(([k, o]) => [k, shot(o)]));
  return { takes, find: { moments: inspect(all, shots) } };
}

/** Prints each chosen moment with the table around it. */
const brief = (s: any) => JSON.stringify({ ...s, history: s.history?.length, stock: s.stock?.length, done: s.done?.slice(-1), ready: undefined, ballots: undefined });
const inspect = (cfg: any, shots: Record<string, Shot>) => async (s: any) => {
  for (const [k, o] of Object.entries(shots)) {
    const M = await best(s, o, cfg).catch((e) => console.log(k, 'NONE', e.message));
    if (!M) continue;
    const first = ev(M.r, M.at), last = ev(M.r, M.at + M.n - 1);
    console.log(k, 'seed', M.seed, 'score', M.sc, 'move', M.at, M.r.log.slice(M.at, M.at + M.n).map((l: any) => l.seat + ':' + l.move.join(' ')).join(', '));
    console.log('  before', brief(first.a));
    console.log('  after ', brief(last.b));
  }
};

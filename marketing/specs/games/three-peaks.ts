import { video } from 'kit';
import { type Ev, type Shot, film, look } from './shared/cards';
import * as T from 'repo/games/three-peaks/rules';

/** Solves a deal with every card known, trying the longest runs first. */
function solve(s: any, greedy = false) {
  const cards = s.cards.slice(), stock = s.stock.slice(), path: number[] = [], dead = new Set<string>();
  let work = 60000;
  const go = (top: number, k: number, left: number): boolean => {
    if (!left) return true;
    if (--work < 0) return false;
    const key = cards.map((c: number) => (c < 0 ? 0 : 1)).join('') + k + ':' + top;
    if (dead.has(key)) return false;
    const opts = T.playable({ cards, waste: [top] }), hint = T.advise({ cards, waste: [top] });
    opts.sort((x, y) => (y === hint ? 1 : 0) - (x === hint ? 1 : 0));
    for (const i of opts) {
      const c = cards[i];
      cards[i] = -1; path.push(i);
      if (go(c, k, left - 1)) return true;
      cards[i] = c; path.pop();
    }
    if (k > 0 && !(greedy && opts.length)) { path.push(-1); if (go(stock[k - 1], k - 1, left)) return true; path.pop(); }
    dead.add(key);
    return false;
  };
  return go(s.waste[0], stock.length, 28) ? path : [];
}
let plan: number[] = [];

const cfg = {
  open: { settings: { level: 'easy' }, w: 480 }, seeds: 80, crop: ['.z-stats', '.z-table'], gap: 0.5,
  choose: (s: any, _: number, i: number) => { if (!i) plan = solve(s); return plan[i] >= 0 ? ['play', plan[i]] : ['draw']; },
  tap: (e: Ev) => (e.mv[0] === 'play' ? `.tp-peaks [data-card="${T.face(e.a.cards[e.mv[1]])}"]` : '.tp-foot .z-pile'),
};
const shot = film(cfg);
const run = (e: Ev) => { let n = 0; while (e.r.log[e.i + n]?.move[0] === 'play') n++; return n; };
const fresh = (e: Ev) => e.i > 0 && e.r.log[e.i - 1].move[0] === 'draw';

const shots: Record<string, Shot> = {
  // A steady run early on.
  a: { n: 7, rate: (e) => (fresh(e) && T.left(e.a) > 18 && run(e) >= 7 && T.rank(T.topOf(e.a)) === 5 ? 10 - run(e) / 10 : 0) },
  // The longest run.
  b: { choose: (s: any, _: number, i: number) => { if (!i) plan = solve(s, true); return plan[i] >= 0 ? ['play', plan[i]] : ['draw']; },
    rate: (e) => {
      if (!fresh(e) || T.left(e.a) > 24 || run(e) < 9) return 0;
      const n = run(e), len = Math.min(n, 12);
      return [n, e.i + n - len, len];
    }, gap: (e, k) => (e.r.log[e.i + 1]?.move[0] === 'play' ? 0.36 : 1) },
  // Clear the last cards.
  c: { back: 5, win: true, gap: 0.5, tail: 1.4, rate: (e) => (e.end && e.r.log.slice(e.i - 5).every((l: any) => l.move[0] === 'play') ? T.scoreOf(e.b) : 0) },
};

export default video({
  hook: 'Chain cards one rank up or down',
  caption: 'Clear all three peaks. Every deal can be won, and there is a new one each day.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'A six takes a five or a seven' },
    { take: 'b', cap: 'Each card in a run scores more' },
    { take: 'c', cap: 'Clear all three peaks to win' },
  ],
  find: { moments: look(cfg, shots) },
});

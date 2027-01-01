import { video } from 'kit';
import { type Ev, type Shot, ev, film, look, val, tricks } from './shared/cards';

const cfg = {
  open: { settings: { length: 'one' } }, seeds: 60, crop: ['.tw-chart', '.tw-table', '.z-hand'], css: '.tw-hint,.z-seats{display:none!important}',
  tap: (e: Ev) => (e.mv[0] === 'drive' ? `.tw-spot[data-place="${e.mv[1]}"]` : `.z-hand [data-card="${e.mv[1]}"]`),
  gap: (e: Ev) => (e.mv[0] === 'drive' ? 1 : e.b.trick.length ? 0.6 : 1.5),
};
const shot = film(cfg);
const got = (e: Ev) => (e.mv[0] === 'play' && !e.b.trick.length ? e.b.done.at(-1) : null);
const whole = (f: any, post: number) => (e: Ev) => { const x = got(e), sc = x ? f(x.plays, x.winner, x.plays.find((p: any) => p.seat === 0).card, e, x) : 0; return sc > 0 ? [sc, e.i - 1, 2 + post] : 0; };
const mid = (e: Ev) => e.b.driver === 0 && e.a.done.length >= 1 && e.a.done.length <= 5;

const shots: Record<string, Shot> = {
  a: { rate: whole( (t, w, m, e, x) => (mid(e) && t[0].seat && m[1] === x.trump && t[0].card[1] !== x.trump ? val(t[0].card) + e.a.land.points[ev(e.r, e.i + 1).mv[1]] : 0), 1) },
  b: { from: 100, crop: ['.tw-chart', '.tw-table'], tap: (e: Ev) => (e.mv[0] === 'drive' ? `.tw-spot[data-place="${e.mv[1]}"]` : '.tw-table .z-play'), rate: tricks(got, (t, w, m, e, x) => {
    if (!mid(e) || t[0].seat) return 0;
    const to = ev(e.r, e.i + 1).mv[1], s = e.a.land.suits[to];
    return s !== x.trump ? e.a.land.points[to] * 3 + e.b.hands[0].filter((c: string) => c[1] === s).length * 2 : 0;
  }, 0, 1) },
  c: { win: true, tail: 0.8, css: '.z-seats{display:grid!important}', crop: ['.z-seats', '.tw-chart', '.tw-table', '.z-hand'], rate: tricks(got, (t, w, m, e) => (e.end && !w ? 1 + e.b.scores[0] - e.b.scores[1] + (e.a.taken[0] <= e.a.taken[1] ? 10 : 0) : 0), 1) },
};

export default video({
  hook: 'Steer a shared wagon to choose trump',
  caption: 'Each region on the map pays 1 to 3 points. Play with up to 4 people.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Win a trick to drive the wagon' },
    { take: 'b', cap: 'Where you stop sets the next trump' },
    { take: 'c', cap: 'Collect the most points to win' },
  ],
  find: { moments: look(cfg, shots) },
});

import { video } from 'kit';
import { type Ev, type Shot, ev, film, look, span } from './shared/cards';

const took = (e: Ev) => (e.mv[0] === 'play' ? e.b.played.at(-1).took : 0);
const cfg = {
  seeds: 80, crop: ['.z-seats', '.u-table', '.z-hand'], css: '.u-hint{display:none!important}',
  gap: (e: Ev) => (took(e) ? 1.2 : 0.8),
};
const shot = film(cfg);
const red = (e: Ev) => 'HD'.includes(e.mv[1][1]);
const mid = (e: Ev) => !e.seat && e.mv[0] === 'play' && e.a.played.length >= 3 && e.a.played.length <= 10;

const shots: Record<string, Shot> = {
  a: { n: 3, rate: (e) => (mid(e) && took(e) >= 10 && took(e) <= 18 && e.a.hand === 0 ? took(e) + (took(ev(e.r, e.i + 2)) ? 10 : 0) : 0) },
  b: { n: 3, rate: (e) => {
    if (!mid(e) || took(e)) return 0;
    const [, f, g] = span(e, 3);
    return !took(f) && red(f) === red(e) && red(g) === red(e) && took(g) ? took(g) : 0;
  } },
  c: { back: 2, win: true, tail: 1.4, rate: (e) => (e.end && !e.seat && took(e) ? took(e) + (e.a.scores[0] + e.a.taken[0] <= e.a.scores[1] + e.a.taken[1] ? 30 : 0) : 0) },
};

export default video({
  hook: 'Beat the top card for the whole pile',
  caption: 'You and your opponent each hold one card of every number from 2 to 9.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Score the sum of every card in the pile' },
    { take: 'b', cap: 'Lower cards make the pile richer' },
    { take: 'c', cap: 'Come out ahead after two hands' },
  ],
  find: { moments: look(cfg, shots) },
});

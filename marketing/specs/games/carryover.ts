import { video } from 'kit';
import { type Ev, type Shot, film, look, tricks } from './shared/cards';

const cfg = {
  seeds: 40, crop: ['.z-seats', '.z-table', '.z-hand'], css: '.z-status{display:none!important}',
  gap: (e: Ev) => (e.b.trick.length ? 0.6 : 1.5),
};
const shot = film(cfg);
const get = (e: Ev) => (e.mv[0] === 'play' && !e.b.trick.length ? e.b.done.at(-1) : null);
const mid = (e: Ev) => e.a.done.length >= 1 && e.a.done.length <= 5;

const shots: Record<string, Shot> = {
  // Beat a rival's card for the prize.
  a: { rate: tricks(get, (t, w, m, e, x) => (mid(e) && !w && t[0].seat && x.points >= 6 && m[0] !== 'T' ? x.points : 0), 0, 2) },
  // Win with a ten, then take the ten points it set up.
  b: { rate: tricks(get, (t, w, m, e, x) => (mid(e) && !w && m[0] === 'T' && e.b.done.length < 9 && e.r.hist[e.i + 3].state.done.at(-1).winner === 0 ? x.points + (t[0].seat ? 5 : 0) : 0), 0, 2), gap: (e) => (e.b.trick.length ? 0.5 : 1.4) },
  // The last tricks of the match.
  c: { back: 3, win: true, tail: 1.4, gap: (e) => (e.b.trick.length ? 0.45 : 1.2), rate: (e) => (e.end && e.b.done.at(-1).winner === 0 ? e.b.done.at(-1).points + 1 : 0) },
};

export default video({
  hook: 'The winning card sets the next prize',
  caption: 'You and your rival hold the same nine numbers in a two-player trick-taking game.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'The higher card takes the prize' },
    { take: 'b', cap: 'Win with a 10 and the next is worth 10' },
    { take: 'c', cap: 'The higher total wins the match' },
  ],
  find: { moments: look(cfg, shots) },
});

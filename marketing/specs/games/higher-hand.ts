import { video, type Cap } from 'kit';
import { type Ev, type Shot, ev, press, film, look, span } from './shared/cards';
import * as H from 'repo/games/higher-hand/rules';
import * as S from 'repo/games/higher-hand/shapes';

const shape = (e: Ev) => (e.mv[0] === 'play' ? S.shapeOf(e.mv[1]) : null) as any;
const under = (e: Ev) => { const t = H.toBeat(H.climbOf(e.a.turns, 3)); return t ? S.shapeOf(t.cards) : null; };
const card = (x: string) => `.z-hand [data-card="${x}"]`;
const cfg = {
  open: { count: 3, settings: { length: 'one' }, auto: false }, seeds: 60, crop: ['.z-seats', '.hh-table', '.z-hand'], css: '.z-status,.z-bar{display:none!important}',
  act: async (c: Cap, e: Ev) => {
    if (e.mv[0] !== 'play') return;
    const cs = e.mv[1];
    if (under(e)) await press(c, card(cs[0]), 0.5);
    else for (const x of shape(e).run ? [cs[0], cs.at(-1)] : cs) await press(c, card(x), 0.25);
  },
  tap: (e: Ev, c: Cap) => (e.mv[0] === 'play' ? card(e.mv[1][0]) : c.loc('.hh-acts .z-button').first()),
  gap: (e: Ev) => (e.mv[0] === 'pass' ? 0.4 : 0.8),
};
const shot = film(cfg);
const mine = (e: Ev) => !e.seat && shape(e) && !e.end;

const shots: Record<string, Shot> = {
  // Beat a run or a pair with a higher one.
  a: { back: 2, rate: (e) => { const s = mine(e) && shape(e), u = s && under(e); return u && !S.isBomb(s) && s.size >= 2 && e.a.hands[0].length >= 6 && e.a.hands[0].length <= 11 && span(e, 2, -2).some((f) => shape(f)) ? s.size + (s.run ? 2 : 0) : 0; } },
  // Three of a kind beats a high single or pair, and everyone passes.
  b: { back: 1, n: 4, tail: 0.8, rate: (e) => { const s = mine(e) && shape(e), u = s && under(e); if (!u || S.isBomb(u) || s.run || s.size !== 3) return 0; const w = span(e, 2, 1); return w.length && w.every((f) => f.mv[0] === 'pass') && shape(ev(e.r, e.i - 1)) ? 1 + u.rank : 0; } },
  // Go out.
  c: { back: 2, win: true, tail: 1.8, rate: (e) => (e.end && shape(e).size >= 2 ? e.b.scored.points + shape(e).size * 3 : 0) },
};

export default video({
  hook: 'Beat every play with a higher one',
  caption: 'A climbing card game for 3 or 4 players. Twos are high and the first player out scores.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Answer a run with a higher run' },
    { take: 'b', cap: 'Three of a kind beats even a 2' },
    { take: 'c', cap: 'Empty your hand first to score' },
  ],
  find: { moments: look(cfg, shots) },
});

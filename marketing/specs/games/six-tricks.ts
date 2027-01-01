import { video } from 'kit';
import { type Ev, type Shot, ev, film, look, val } from './shared/cards';
import * as S from 'repo/games/six-tricks/rules';

const memo = new WeakMap<any, S.Table>();
const T = (s: any) => { if (!memo.has(s)) memo.set(s, S.tableOf(s.deal, s.played)); return memo.get(s)!; };
const done = (e: Ev) => T(e.b).done.length > T(e.a).done.length;
const cfg = {
  seeds: 60, crop: ['.st-head', '.st-own'], css: '.st-controls{display:none!important}',
  gap: (e: Ev) => 0.35 + 0.35 * (e.b.played.length - e.a.played.length - 1) + (done(e) && !e.end ? 1.1 : 0),
};
const shot = film(cfg);
/** The trick finished by move `e`, and how many of my moves it took. */
const trick = (e: Ev, f: (t: S.Finished, w: any, e: Ev) => number) => {
  if (!done(e)) return 0;
  const t = T(e.b).done.at(-1)!, sc = f(t, t.plays.find((p) => p.seat === t.winner), e);
  if (!(sc > 0)) return 0;
  const n = T(e.a).done.length;
  const two = e.i > 0 && T(ev(e.r, e.i - 1).a).done.length === n;
  return [sc, two ? e.i - 1 : e.i, two ? 2 : 1];
};

const shots: Record<string, Shot> = {
  a: { rate: (e) => trick(e, (t, w) => (!e.end && e.i > 1 && t.winner === 2 && w.card[1] === t.plays[0].card[1] && T(e.b).done.length <= 3 ? 1 + val(w.card) + (t.plays[0].seat === 0 ? 5 : 0) : 0)) },
  b: { rate: (e) => trick(e, (t, w) => (!e.end && e.i > 1 && S.mine(t.winner) && w.card[1] === e.a.deal.trump && w.card[1] !== t.plays[0].card[1] ? 1 + Math.max(...t.plays.filter((p) => !S.mine(p.seat)).map((p) => val(p.card))) : 0)) },
  c: { win: true, tail: 0.8, crop: ['.st-head', '.st-own', '.st-controls'], css: '.st-controls{display:flex!important}', rate: (e) => trick(e, (t, w) => (e.end ? 1 + (S.sizeOf(e.a.deal) - T(e.b).done.length) * 5 + e.a.deal.target : 0)) },
};

export default video({
  hook: 'Play both hands with every card showing',
  caption: 'Six Tricks is a daily trick-taking puzzle. Every deal can be made, and you get three tries.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: "Win tricks with your partner's hand too" },
    { take: 'b', cap: 'Out of that suit, so cut in with trump' },
    { take: 'c', cap: 'Reach the target to solve the deal' },
  ],
  find: { moments: look(cfg, shots) },
});

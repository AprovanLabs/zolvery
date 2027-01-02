import { video, type Cap } from 'kit';
import { type Ev, type Shot, press, film, look, span } from './shared/cards';
import * as L from 'repo/games/liars-dice/rules';

const cfg = {
  open: { count: 3 }, seeds: 60, crop: ['.z-seats', '.l-table', '.l-controls'], css: '.z-status,.l-table ~ .l-acts{display:none!important}', extra: 20,
  choose: async (s: any, seat: number, _: number, bot: any) => {
    const m = await bot();
    if (seat || m[0] !== 'bid') return m;
    const now = L.top(s), all = L.sum(s.dice.map((d: number[]) => d.length)), [n, f] = m[1];
    const base = now ? L.least(now, now.face) : Math.floor(all / 5);
    const low = Math.max(L.least(now, f), base);
    return low > all ? ['call'] : ['bid', [Math.min(all, low + 1, Math.max(low, n)), f]];
  },
  act: async (c: Cap, e: Ev) => {
    if (e.mv[0] !== 'bid') return;
    const [n, f] = e.mv[1];
    if (L.top(e.a)?.face !== f) await press(c, c.loc('.l-faces .z-die').nth(f - 2), 0.3);
    if (Number(await c.loc('.l-count b').textContent()) < n) await press(c, '[aria-label="More dice"]', 0.3);
  },
  tap: (e: Ev, c: Cap) => c.loc('.l-acts .z-button').nth(e.mv[0] === 'call' ? 1 : 0),
  gap: (e: Ev) => (e.mv[0] === 'call' ? 1.6 : 0.8),
};
const shot = film(cfg);
const bids = (w: Ev[]) => w.length > 0 && w.every((f) => f.mv[0] === 'bid');
const full = (e: Ev) => e.a.dice.every((d: number[]) => d.length >= 3);

const shots: Record<string, Shot> = {
  a: { n: 4, rate: (e) => (!e.seat && e.a.bids.length >= 1 && full(e) && bids(span(e, 4)) ? 1 + L.countOf(e.a.dice[0], e.mv[1][1]) + (e.mv[1][1] !== L.top(e.a)!.face ? 2 : 0) : 0) },
  b: { back: 2, rate: (e) => (!e.seat && e.mv[0] === 'call' && !e.end && e.a.bids.length >= 2 && e.b.shown.loser && full(e) ? 1 + (e.b.shown.bid.count - e.b.shown.found) * 3 + e.b.shown.bid.count : 0) },
  c: { back: 2, seeds: 200, win: true, tail: 0.8, rate: (e) => (e.end && !e.seat && e.a.bids.length >= 2 && e.b.shown.found < e.b.shown.bid.count ? 1 + e.b.dice[0].length + e.b.shown.dice[e.b.shown.loser].length * 10 : 0) },
};

export default video({
  hook: 'Guess how many fives the table is hiding',
  caption: "Ones are wild, and whoever loses a call loses a die. Up to 5 players can sit at the table.",
  mood: 'sneaky',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Bid on the dice hidden at the table' },
    { take: 'b', cap: 'Call a bluff to reveal every die' },
    { take: 'c', cap: 'Be the last player with dice left' },
  ],
  find: { moments: look(cfg, shots) },
});

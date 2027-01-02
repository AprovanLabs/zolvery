import { video, type Cap } from 'kit';
import { type Ev, type Shot, ev, touch, press, film, look } from './shared/cards';

const NAMES: any = { C: 'Clubs', D: 'Diamonds', H: 'Hearts', S: 'Spades' };
const card = (e: Ev) => e.mv[1]?.card as string;
const top = (e: Ev) => e.a.pile.at(-1) as string;
const plain = (r: any, i: number, n: number) => r.log.slice(i, i + n).length === n && r.log.slice(i, i + n).every((l: any, k: number) => l.move[0] === 'play' && l.move[1].card[0] !== '8' && !r.hist[i + k + 1].result);

const cfg = {
  seeds: 40, crop: ['.z-seats', '.z-table', '.z-hand'], css: '.z-status{display:none!important}', gap: 0.8,
  tap: (e: Ev) => (card(e) ? `.z-hand [data-card="${card(e)}"]` : '.z-pile'),
  async act(c: Cap, e: Ev, k: number) {
    if (card(e)?.[0] !== '8' || !e.b.hands[0].length) return false;
    await press(c, `.z-hand [data-card="${card(e)}"]`, 0.8);
    await touch(c, c.loc(`.ce-suits [aria-label^="${NAMES[e.mv[1].suit]}"]`));
    await c.rec(0.1);
    c.mark('m' + k);
    await c.move(e.mv);
    return true;
  },
};
const shot = film(cfg);

const shots: Record<string, Shot> = {
  // Four plain plays, where I match a suit and then a rank.
  a: { n: 4, rate: (e) => {
    if (e.seat || e.i < 2 || !plain(e.r, e.i, 4) || e.a.hands[0].length < 5 || e.a.hands[0].length > 6) return 0;
    const f = ev(e.r, e.i + 2);
    return card(e)[1] === e.a.suit && card(f)[1] !== f.a.suit ? -e.i / 100 + 2 : 0;
  } },
  // A wild eight, and the rival has to draw.
  b: { n: 3, rate: (e) => (!e.seat && card(e)?.[0] === '8' && e.b.hands[0].length >= 3 && e.mv[1].suit !== e.a.suit && e.r.log[e.i + 1]?.move[0] === 'draw' ? 1 + e.r.hist[e.i + 2].state.turns.at(-1).drew : 0) },
  // Play the last cards and go out.
  c: { back: 4, win: true, gap: 0.6, tail: 1.8, len: 5, rate: (e) => (e.end && !e.b.scored.stuck && plain(e.r, e.i - 4, 4) ? 1 + e.a.hands[1].length : 0) },
};

export default video({
  hook: 'Eights are wild in this race to go out',
  caption: 'Up to four people can play. Keep an eight for when nothing else in your hand fits.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Match the suit or the rank' },
    { take: 'b', cap: 'Play an eight and name the next suit' },
    { take: 'c', cap: 'Empty your hand first to win' },
  ],
  find: { moments: look(cfg, shots) },
});

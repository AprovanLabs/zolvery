import { video, type Cap } from 'kit';
import { type Ev, type Shot, ev, press, film, look, span } from './shared/cards';

/** Plays a short match with one bluff of mine, one caught bluff, and a doubted finish. */
function choose(s: any, seat: number) {
  const h: string[] = s.hands[seat], r = s.ranks[s.at], t = s.turns - 3;
  const yes = h.filter((c) => c[0] === r), no = h.filter((c) => c[0] !== r);
  const lied = s.claim && s.pile.slice(-s.claim.count).some((c: string) => c[0] !== s.claim.rank);
  if (s.claim && (!s.hands[s.claim.seat].length || t >= 45)) return s.claim.seat ? ['trust'] : ['doubt', s.turns];
  if (!seat && lied) return ['doubt', s.turns];
  if (seat === 1 && s.claim && t === 10 && !lied) return ['doubt', s.turns];
  if (!seat) {
    if (t < 6) return ['play', no.length >= 2 && h.length > 3 ? no.slice(0, 2) : h.slice(0, 1)];
    if (yes.length === h.length) return ['play', yes];
    if (t < 12) return ['play', yes.length ? yes.slice(0, 2) : no.slice(0, 1)];
    const keep = no.filter((c) => c[0] !== s.ranks[(s.at + 3) % 7]).concat(no.filter((c) => c[0] === s.ranks[(s.at + 3) % 7]));
    const out = [...yes, ...keep].slice(0, Math.min(3, h.length - 1));
    return ['play', out.length ? out : h.slice(0, 1)];
  }
  if (h.length <= 2) return ['play', no.length ? no.slice(0, 1) : h.slice(0, 1)];
  if (seat === 2 && t === 5) return ['play', (no.length >= 3 ? no : [...no, ...yes]).slice(0, Math.min(3, h.length - 1))];
  return ['play', yes.length ? yes.slice(0, 2) : no.slice(0, 1)];
}
const cfg = {
  open: { count: 3 }, seeds: 80, choose, max: 60, crop: ['.z-seats', '.d-table', '.z-hand', '.d-acts'], css: '.z-status{display:none!important}',
  act: async (c: Cap, e: Ev) => { if (e.mv[0] === 'play') for (const x of e.mv[1]) await press(c, `.z-hand [data-card="${x}"]`, 0.35); },
  tap: (e: Ev, c: Cap) => c.loc('.d-acts .z-button').nth(e.mv[0] === 'doubt' ? 0 : 1),
  gap: (e: Ev) => (e.mv[0] === 'doubt' ? 1.8 : 0.8),
};
const shot = film(cfg);
const lied = (e: Ev) => e.mv[0] === 'play' && e.mv[1].some((c: string) => c[0] !== e.b.claim.rank);

const shots: Record<string, Shot> = {
  // Bluff two cards and get away with it.
  a: { n: 4, gap: 0.6, rate: (e) => (!e.seat && e.a.turns === 3 && lied(e) && e.mv[1].length === 2 && span(e, 4).every((f) => f.mv[0] === 'play') && ev(e.r, e.i + 3).mv[1].length === 2 ? 1 + e.a.pile.length + 1 : 0) },
  // Catch a rival bluffing.
  b: { back: 2, gap: (e: Ev) => (e.mv[0] === 'doubt' ? 1.3 : 0.7), rate: (e) => (!e.seat && e.mv[0] === 'doubt' && e.b.doubt.lied && e.a.turns === 9 && e.a.hands[0].length >= 3 && e.b.doubt.cards.length >= 2 ? e.b.doubt.took : 0) },
  // Go out honestly and survive the doubt.
  c: { back: 1, win: true, tail: 0.6, rate: (e) => (e.end && e.mv[0] === 'doubt' && e.b.doubt.claim.seat === 0 ? e.b.doubt.cards.length : 0) },
};

export default video({
  hook: 'Bluff about the cards you play face down',
  caption: 'A bluffing game for 3 to 5 players. Doubt a false claim and the bluffer takes the whole pile.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Claim the next rank, true or not' },
    { take: 'b', cap: 'Catch a bluff and they take the pile' },
    { take: 'c', cap: 'Get rid of all your cards to win' },
  ],
  find: { moments: look(cfg, shots) },
});

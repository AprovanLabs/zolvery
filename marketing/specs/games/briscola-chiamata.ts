import { video, type Cap } from 'kit';
import { ORDER, points } from 'repo/games/briscola-chiamata/rules';
import { type Ev, type Shot, press } from './shared/cards';
import { cards, look, rest, scene as staged, table, takes } from './shared/staged-cards';

const scene = (deal: (s: any) => any, moves: any[], o: Partial<Shot> & { skip?: number } = {}) => staged(deal, moves, { seek: true, ...o });

const SEATS = [0, 1, 2, 3, 4];
const cfg = {
  ...table, css: table.css + '.z-hand-recap>.z-button{display:none!important}',
  gap: (e: Ev) => (e.b.trick.length ? (e.seat ? 0.5 : 0.75) : 2.2),
};
const play = (s: string) => cards(s).map((c) => ['play', c]);
const sum = (list: any[]) => list.reduce((n, c) => n + points(c), 0);
const left = (used: string[]) => rest(used, ORDER.join(''));
const auction = (s: any, bid: number) => ({ ...s.auction, turn: null, high: bid, leader: 0, made: SEATS.map((i) => (i ? null : bid)), passed: SEATS.map((i) => i > 0) });

/** I won the bid at 71. */
const opening = cards('3S KS QS 3H 7H 6H 5C 4D');
const others = left([...opening, 'AH', '2S', 'JS']);
const dealt = [opening, ['2S', ...others.slice(0, 7)], ['JS', ...others.slice(7, 14)], ['AH', ...others.slice(14, 21)], others.slice(21)];

/**
 * A hand where I called the ace of hearts, held by seat 3, and am about to play. `down` is the trick so far,
 * `next` the rest of it from me, and `keep` what each seat holds after it. Earlier tricks go to `winners` in turn.
 */
function deal(down: string, next: string, keep: string[], winners: number[], rich: string, final = false) {
  const now = cards(next), from = 5 - cards(down).length;
  const trick = cards(down).map((card, k) => ({ seat: from + k, card }));
  const hands = SEATS.map((i) => [...now.filter((_, k) => k === i), ...cards(keep[i] ?? '')]);
  const pool = [...cards(rich), ...left([...cards(down), ...hands.flat(), ...cards(rich)])];
  if (pool.length !== winners.length * 5 || hands.some((h, i) => h.length !== (i < from ? 8 : 7) - winners.length)) throw new Error('misdealt');
  const history: any[] = [], taken = [0, 0, 0, 0, 0];
  let lastTrick: any = null;
  for (const [t, winner] of winners.entries()) {
    const list = pool.slice(t * 5, t * 5 + 5), plays = list.map((card, seat) => ({ seat, card }));
    history.push(...plays); taken[winner] += sum(list);
    lastTrick = { plays, winner, points: sum(list) };
  }
  return (s: any) => ({
    ...(final ? { hand: 3, scores: [2, 0, -1, 1, -2], gathered: [70, 50, 40, 50, 30] } : {}),
    phase: 'play', auction: auction(s, 71), caller: 0, bid: 71, called: 'AH', trump: 'H', partner: 3, revealed: history.some((p) => p.card === 'AH'),
    turn: 0, trick, history, taken, lastTrick, hands,
  });
}

const shots: Record<string, Shot> = {
  // Call the ace of hearts, then lead.
  a: scene((s) => ({ phase: 'call', auction: auction(s, 71), caller: 0, bid: 71, turn: 0, hands: dealt }), [['call', 'AH'], ...play('3S 2S JS')], {
    lead: 0.3,
    act: async (c: Cap, e: Ev) => {
      if (e.mv[0] !== 'call') return;
      await press(c, '.z-bids[data-suits] button[aria-label^="Hearts"]', 0.6);
    },
    tap: (e: Ev) => (e.mv[0] === 'call' ? '.bc-call .z-bid-actions button' : `.z-hand [data-card="${e.mv[1]}"]`),
    gap: (e) => (e.mv[0] === 'call' ? 1.3 : 0.5),
  }),
  // A rival trumps my ace, and my hidden partner trumps higher.
  b: scene(deal('KS', 'AS 2H 3C AH', ['3H KH QH', '5S 4C 6S', '6C 7C 2D', '7D 5D 6D', 'KD 4S 2C'], [0, 1, 0, 4], 'AD 3D 7S QS JS AC 3S KC QC JC'), play('AS 2H 3C AH'), { gap: (e) => (e.b.trick.length ? 0.7 : 1.7) }),
  // Taking this trick carries the pair past the bid.
  c: scene(deal('3D AC KS', '3H 5C', ['KH', '4D', '5D', '6D', '7D'], [1, 0, 3, 2, 0, 4], 'AS 3S KC QC JC  AH AD 4H 5H 6H  3C KD QD JD 2H  QS QH JH JS 2S  7H 4S 5S 6S 7S  4C 6C 7C 2C 2D', true), play('3H 5C KH 4D'), {
    lead: 0.45, gap: (e) => (e.b.trick.length ? 0.6 : 1.75), tail: 0.2,
  }),
};

export default video({
  hook: 'Call a card and its holder is your partner',
  caption: 'Briscola Chiamata is an Italian card game for five. The caller and a secret partner play against the other three.',
  takes: takes(cfg, shots),
  parts: [
    { take: 'a', cap: "You don't know who holds that ace" },
    { take: 'b', cap: 'Playing that ace reveals your partner' },
    { take: 'c', cap: 'This trick makes your bid of 71' },
  ],
  find: { moments: look(cfg, shots) },
});

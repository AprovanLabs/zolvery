import { video } from 'kit';
import type { Ev, Shot } from './shared/cards';
import { cards, look, rest, scene as staged, snug, table, takes } from './shared/staged-cards';

const scene = (deal: (s: any) => any, moves: any[], o: Partial<Shot> & { skip?: number } = {}) => staged(deal, moves, { seek: true, ...o });

const cfg = {
  ...table, fit: snug(), open: { count: 3, room: 640 },
  gap: (e: Ev) => (e.b.trick.length ? 0.65 : 1.8),
};

/** A table partway through. Seat `led` leads the cards in `down`, and the trick `past` came before. */
function deal(tricks: number, past: string, led: number, down: string, hands: string[]) {
  const at = (from: number, s: string) => cards(s).map((card, i) => ({ seat: (from + i) % 3, card }));
  const trick = at(led, down), held = hands.map(cards);
  const waste = [...cards(past), ...rest([...cards(past), ...cards(down), ...held.flat()])];
  return () => ({
    hands: held, trick, turn: (led + trick.length) % 3, out: [], tricks, moves: tricks * 3 + trick.length,
    last: { plays: at(led, past), high: led, taken: null, drew: false },
    known: [[], [], []], voids: [[], [], []], gone: waste, waste, over: null,
  });
}
const play = (s: string) => cards(s).map((c) => ['play', c]);

const shots: Record<string, Shot> = {
  // Everyone follows suit, so the trick is thrown away.
  a: scene(deal(6, 'QS 6S 3S', 1, '7H', ['4H 9H 3C 8C 5D JD 2S', '5H TC 6D 8D 4S 9S', 'KH 3H QC 4D 5S KS 8S']), play('KH 4H QC 3C')),
  // Out of diamonds, I hand the trick to whoever played highest.
  b: scene(deal(9, 'JC 5C 4C', 1, '8D', ['AH 6H 3H 7C TS 2S', 'QH 2C 6D 3D 7S', 'KD 9H TC 5D QS']), play('KD AH 9H 3H'), { gap: (e) => (e.b.trick.length ? 0.65 : 1.8) }),
  // I duck under a rival's king with my last card, and the king is left holding cards.
  c: scene(deal(14, '8H 4H 2H', 1, '5D', ['3D', '', 'KD QS 7S 2C 6D TH 9C']), play('KD 3D'), { lead: 0.4, gap: (e) => (e.end ? 3.1 : 0.8), tail: 0 }),
};

export default video({
  hook: 'The highest card can get stuck with the pile',
  caption: 'Thulla is a Punjabi card game for 3 to 8 players, also called Getaway. The last one holding cards loses.',
  takes: takes(cfg, shots),
  parts: [
    { take: 'a', cap: 'Nobody picks up when all follow suit' },
    { take: 'b', cap: 'Out of diamonds, so they take the pile' },
    { take: 'c', cap: 'Play under the king to get away first' },
  ],
  find: { moments: look(cfg, shots) },
});

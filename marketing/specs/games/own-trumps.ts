import { video } from 'kit';
import type { Ev, Shot } from './shared/cards';
import { cards, look, rest, scene as staged, snug, table, takes } from './shared/staged-cards';

const scene = (deal: (s: any) => any, moves: any[], o: Partial<Shot> & { skip?: number } = {}) => staged(deal, moves, { seek: true, ...o });

const cfg = {
  ...table, fit: snug(), open: { count: 2 }, css: '.z-bout-actions{display:none!important}.ot-next:not(:has(*)){visibility:hidden}',
  gap: (e: Ev) => (e.end ? 1.8 : e.mv[0] === 'take' ? 1.2 : e.seat ? 0.65 : 0.85),
};
const play = (s: string) => cards(s).map((c) => (c === 'take' ? ['take'] : ['play', c]));

/** My trumps are hearts and my rival's are spades. The rival laid the top card. */
function deal(pile: string, hands: string[]) {
  const laid = cards(pile).map((card, i, all) => ({ card, by: (all.length - i) % 2, beat: (all.length - 1 - i) % 2 === 1 }));
  const held = hands.map(cards), gone = rest([...cards(pile), ...held.flat()], '6789TJQKA');
  return () => ({
    trumps: ['H', 'S'], turn: 0, free: false, out: [], moves: 60, known: [[], []], over: null, hands: held, pile: laid, gone,
    steps: [{ n: 60, seat: 1, card: laid.at(-1).card, beat: false, took: 0, pair: [laid.at(-1)], size: laid.length, left: held[1].length }],
  });
}

const shots: Record<string, Shot> = {
  // Beat a king with a low heart, then leave a card.
  a: scene(deal('8D 9D 7C JC KD', ['7H QH 8C TD 9S', 'QS 8S JD 6C AC']), play('7H 8C 8S JD'), { gap: (e) => (e.seat ? 0.8 : 0.95) }),
  // A high card of their own suit makes my rival take five.
  b: scene(deal('6D 8D 9C TC 7S 9S QD', ['KH KS 8H 7C JD', 'QS JS 8C KD 9D']), play('KH KS take 8H'), { gap: (e) => (e.mv[0] === 'take' ? 1.4 : 0.9) }),
  // Beat the last card and go out.
  c: scene(deal('7D 8D TC JC 9S TS KC', ['TH 6D', 'QS 8S 7C 9D QC']), play('TH 6D'), { lead: 0.5, gap: (e) => (e.end ? 2.4 : 1.1), tail: 0 }),
};

export default video({
  hook: 'Each player gets a trump suit of their own',
  caption: 'Own Trumps is a Russian shedding game for 2 to 4 players. Your trumps count only on your own turn.',
  takes: takes(cfg, shots),
  parts: [
    { take: 'a', cap: 'Your low heart beats their king' },
    { take: 'b', cap: 'Make them pick up five cards at once' },
    { take: 'c', cap: 'Shed your last two cards to win' },
  ],
  find: { moments: look(cfg, shots) },
});

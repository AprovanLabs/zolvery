import { video } from 'kit';
import { type Ev, type Shot, look } from './shared/cards';
import { cards, rest, scene, takes } from './shared/staged-cards';

const play = (card: string, to: number) => ['play', { card, to }];
const card = (e: Ev) => `.z-hand [data-card="${e.mv[1].card}"]`;

const cfg = {
  open: { count: 3 }, crop: ['.z-seats', '.nn-table', '.nn-hand'], css: '.nn-final{display:none!important}', gap: 0.75, lead: 0.35,
  tap: card,
};

/** A table partway through a round. `past` lists the cards played so far and the totals they left. */
function table(losers: number[], past: string, turn: number, hands: string[], next: string) {
  const steps = past.split(' ').map((p) => p.split(':'));
  const pile = steps.map((p) => p[0]), held = hands.map(cards), top = cards(next);
  const rounds = losers.map((loser) => ({ loser, by: (loser + 2) % 3, total: 99, hands: [[], [], []], pile: [] }));
  return () => ({
    turn, direction: 1, step: 'discard', pile, latest: 1, current: null, reshuffles: 0, closing: null, over: false,
    plays: steps.map(([c, t], i) => ({ seat: (turn + 300 - steps.length + i) % 3, drew: 1, took: null, discarded: [c], note: { total: +t, dir: 1 } })),
    hands: held, stock: [...top, ...rest([...pile, ...held.flat(), ...top])], drawn: [[], [], []],
    total: +steps[steps.length - 1][1], rounds, scores: [0, 1, 2].map((i) => losers.filter((l) => l !== i).length),
  });
}

const shots: Record<string, Shot> = {
  // The total climbs into the nineties.
  a: scene(table([1], '8S:8 QD:18 7C:25 JH:35 6S:41 QC:51 8D:59 JC:69', 0, ['QH 9S 5C', 'JD 4C 7H', '8H 9D 6C'], '2D 3S 7S 6D'),
    [play('QH', 79), play('JD', 89), play('8H', 97), play('2D', 99)], { gap: 0.9 }),
  // A rival's king sends it to 99, and a ten brings it back down.
  b: scene(table([1, 2], '7D:7 QS:17 8C:25 JS:35 6H:41 5D:46', 2, ['TH 8S 6S', '9C 7S 5H', 'KD 3C 7C'], '2C 3H 5S'),
    [play('KD', 99), play('TH', 89), play('7S', 96)], { gap: (e) => (e.mv[1].card === 'KD' ? 1.1 : 0.8) }),
  // My king leaves the next player with nothing to play.
  c: scene(table([1, 2, 1, 2], 'QC:10 8D:18 7H:25 JH:35 6D:41 QS:51 5C:56', 1, ['KH 7D 3S', '8C 6H QD', 'JD 5H 2H'], '6C 4S 2S'),
    [play('8C', 64), play('JD', 74), play('KH', 99)], { gap: (e) => (e.end ? 1.6 : 0.7), tail: 0.3 }),
};

export default video({
  hook: 'Keep adding cards without going over 99',
  caption: 'Everyone adds cards to one total. Save a ten or a nine for when it gets close to 99.',
  takes: takes(cfg, shots),
  parts: [
    { take: 'a', cap: 'Everyone adds to the same total' },
    { take: 'b', cap: 'A ten can take 10 off the total' },
    { take: 'c', cap: 'Your king leaves them stuck at 99' },
  ],
  find: { moments: look(cfg, shots) },
});

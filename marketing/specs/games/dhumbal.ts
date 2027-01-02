import { video, type Cap } from 'kit';
import { type Ev, type Shot, look, press } from './shared/cards';
import { cards, rest, scene, takes } from './shared/staged-cards';

const toss = (c: string) => ['play', { cards: cards(c), from: 'stock' }];
const SHOW = ['show'];

const cfg = {
  open: { count: 3, settings: { rounds: '3' } }, crop: ['.z-seats', '.dh-table', '.dh-acts'], css: '.z-status{display:none!important}.z-board>.z-button{visibility:hidden}', lead: 0.35, gap: 0.8,
  act: async (c: Cap, e: Ev) => { if (e.mv[0] === 'play') for (const x of e.mv[1].cards) await press(c, `.z-hand [data-card="${x}"]`, 0.3); },
  tap: (e: Ev, c: Cap) => (e.mv[0] === 'show' ? c.btn('Show') : c.btn('Throw and draw')),
};

/** A table partway through a round. `past` lists earlier throws, split by commas. */
function table(before: number[][], past: string, turn: number, hands: string[], next: string) {
  const thrown = past.split(',').map(cards), held = hands.map(cards), top = cards(next);
  const rounds = before.map((points) => ({ caller: points.indexOf(0), winners: [points.indexOf(0)], hands: [[], [], []], points }));
  return () => ({
    turn, direction: 1, step: 'discard', pile: thrown.flat(), latest: thrown.at(-1)!.length, current: null, reshuffles: 0, closing: null, over: false,
    plays: thrown.map((discarded, i) => ({ seat: (turn + 300 - thrown.length + i) % 3, drew: 1, took: null, discarded })),
    hands: held, stock: [...top, ...rest([...thrown.flat(), ...held.flat(), ...top])], drawn: [[], [], []],
    rounds, scores: [0, 1, 2].map((i) => before.reduce((n, p) => n + p[i], 0)),
  });
}

const shots: Record<string, Shot> = {
  // Throw a run of hearts, then a pair of nines.
  a: scene(table([], 'KS,QD,TC', 0, ['8H 9H TH 6S 6D', '2C 4D 5S 7C KC', '3D 4H 5C 7S QS'], '2H 3S AD AC'),
    [toss('8H 9H TH'), toss('KC'), toss('QS'), toss('6S 6D')], { gap: (e) => (e.seat ? 0.6 : 0.9), tail: 0.3 }),
  // A rival shows too soon and takes the penalty.
  b: scene(table([[0, 14, 11]], 'KD,QC,TS,9C,8D,TC', 0, ['AS 2D 7H 7C', '2S 5D', '3C 4C 6H'], 'JH 4S'),
    [toss('7H 7C'), SHOW], { gap: (e) => (e.seat ? 2.2 : 1.0), tail: 0.1 }),
  // Show the lowest hand and win the match.
  c: scene(table([[0, 14, 11], [0, 25, 13]], 'KH,QH,TD,9D,9S,8H', 0, ['AH 3H 5H 5S', '4D 6C 6D', '2C 3D 4C'], 'JS 7S 2D'),
    [toss('5H 5S'), toss('6D'), toss('4C'), SHOW], { gap: (e) => (e.mv[0] === 'show' ? 2.0 : e.seat ? 0.55 : 0.9), tail: 0.1 }),
};

export default video({
  hook: 'Throw away high cards to get the lowest hand',
  caption: 'Dhumbal is a Nepali card game for 2 to 5 players. Jacks are worth nothing, and the lowest score wins.',
  takes: takes(cfg, shots),
  parts: [
    { take: 'a', cap: 'Drop a whole run or pair at once' },
    { take: 'b', cap: 'Showing too soon costs 25 points' },
    { take: 'c', cap: 'Show the lowest hand to win the round' },
  ],
  find: { moments: look(cfg, shots) },
});

import { video } from 'kit';
import type { Ev, Shot } from './shared/cards';
import { cards, look, rest, scene as staged, table, takes } from './shared/staged-cards';

const scene = (deal: (s: any) => any, moves: any[], o: Partial<Shot> & { skip?: number } = {}) => staged(deal, moves, { seek: true, ...o });

const PACK = '6789TJQKA';
const hit = (c: string) => ['attack', c];
const beat = (c: string, i = 0) => ['defend', [c, i]];
const TAKE = ['take'];

const cfg = {
  ...table, open: { count: 2, room: 660, w: 500 }, css: '.z-bout-actions{display:none!important}',
  tap: (e: Ev) => `.z-hand [data-card="${e.mv[0] === 'defend' ? e.mv[1][0] : e.mv[1]}"]`,
  gap: (e: Ev) => (e.b.rounds > e.a.rounds ? 1.7 : e.seat ? 0.6 : 0.65),
};

/** A round under way. `down` lists attacks as "7S" or "7S/9S". `stock` ends with the trump card. */
function deal(under: string, by: number, down: string, hands: string[], stock = '', limit = 6) {
  const bouts = cards(down).map((b) => { const [attack, defense] = b.split('/'); return defense ? { attack, by, defense, foe: 1 - by } : { attack, by }; });
  const held = hands.map(cards), left = cards(stock);
  const gone = rest([...cards(down.replaceAll('/', ' ')), ...held.flat(), ...left], PACK);
  return () => ({
    transfer: false, under, trump: under[1], leader: by, attacker: by, defender: 1 - by, turn: bouts.at(-1).defense ? by : 1 - by,
    bouts, limit, taking: false, passed: [], out: [], gone, known: [[], []], rounds: 6, moves: 40, last: null, over: null, hands: held, stock: left,
  });
}

const shots: Record<string, Shot> = {
  // Beat one attack in suit and the next with a trump.
  a: scene(deal('KH', 1, '8S/TS 8D/9D 8C', ['QC 6H JD 7S', 'TD 7C AS'], '9S QS 7D 7H JC AC 9H KH'), [beat('QC', 2), hit('TD'), beat('6H', 3)], { gap: (e) => (e.b.rounds > e.a.rounds ? 1.7 : 0.85) }),
  // Pile matching ranks onto a rival who gives up.
  b: scene(deal('9H', 0, '7S/JS 7C/JC', ['7D JD JH 6H KS', '8S 9C TD 6D'], '8D TC 6C QS AC 9H'), [hit('7D'), TAKE, hit('JD'), hit('JH')], { gap: (e) => (e.b.rounds > e.a.rounds ? 1.8 : e.mv[0] === 'take' ? 0.4 : 0.6) }),
  // My last card attacks, and the rival is left holding everything.
  c: scene(deal('KH', 0, '9C/JC 9S/JS 9D/QD', ['QC QS', 'TS 8S 7D 6C 7S'], '', 6), [hit('QC'), TAKE, hit('QS')], { open: { speed: 'brisk' }, gap: (e) => (e.end ? 3 : e.mv[0] === 'take' ? 0.4 : 0.7), tail: 0 }),
};

export default video({
  hook: 'Beat each attack or pick up all the cards',
  caption: 'Durak is a Russian card game for 2 to 6 players. The last person holding cards is the durak, or fool.',
  takes: takes(cfg, shots),
  parts: [
    { take: 'a', cap: 'Answer with a higher card or a trump' },
    { take: 'b', cap: 'Pile on matching ranks for them to take' },
    { take: 'c', cap: 'Get rid of your last card to win' },
  ],
  find: { moments: look(cfg, shots) },
});

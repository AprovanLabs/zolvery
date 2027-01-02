import { video, type Cap } from 'kit';
import { type Ev, type Shot, look, press } from './shared/cards';
import { cards, scene, takes } from './shared/staged-cards';

const play = (c: string) => ['play', c];
const DARE = ['dare'], YES = ['accept'], NO = ['fold'];

const cfg = {
  crop: ['.z-seats', '.z-table', '.z-hand', '.z-controls'], lead: 0.4, css: '.z-steady > .z-button{visibility:hidden}',
  act: async (c: Cap, e: Ev) => { if (e.mv[0] === 'dare') await press(c, c.btn('Dare'), 0.8); },
  tap: (e: Ev, c: Cap) => (e.mv[0] === 'dare' ? c.btn('Dare for the game') : e.mv[0] === 'accept' ? c.btn('Accept') : `.z-hand [data-card="${e.mv[1]}"]`),
  gap: (e: Ev) => (e.b.trick.length || e.mv[0] !== 'play' ? 0.6 : e.end ? 1.5 : 1.4),
};

/** A hand partway through a match, with me to move. `past` names who won each earlier hand. */
function hand(past: number[], mine: string, theirs: string, table: any, moves: any[], o: Partial<Shot> = {}) {
  const history = past.map((winner) => ({ winner, how: 'played', points: 1 }));
  const scores = [0, 1].map((i) => past.filter((w) => w === i).length);
  return scene(() => ({ hand: past.length, leader: 1, history, scores, hands: [cards(mine), cards(theirs)], ...table }), moves, o);
}
const led = (card: string) => ({ trick: [{ seat: 1, card }] });

const shots: Record<string, Shot> = {
  // A three beats an ace, and the next trick takes the point.
  a: hand([1], '7C KH 3S', '6D 9S', led('AC'), [play('3S'), play('KH'), play('9S')], { gap: (e) => (e.b.trick.length ? 0.5 : 1.6) }),
  // Dare with a weak hand and make them fold.
  b: hand([1, 0, 1], '5D 8H 9C', '6S 7D', led('TH'), [DARE, NO], { gap: (e) => (e.mv[0] === 'dare' ? 1.2 : 1.6), tail: 0.2 }),
  // Accept their dare and win the whole game.
  c: hand([1, 0, 1, 1, 0], '6H 2D 3C', '8S QC AS', { dare: 1 }, [YES, play('AS'), play('2D'), play('3C'), play('QC')], { lead: 0.8, gap: (e) => (e.mv[0] === 'accept' ? 0.4 : e.b.trick.length ? 0.45 : e.end ? 1.6 : 1.35), tail: 0.1 }),
};

export default video({
  hook: 'Dare your rival to play for the whole game',
  caption: 'This three-card duel comes from Put, an English tavern game of the 1500s. Threes are the highest cards.',
  takes: takes(cfg, shots),
  parts: [
    { take: 'a', cap: 'A three is high enough to beat an ace' },
    { take: 'b', cap: 'If they fold, you take a point' },
    { take: 'c', cap: 'Accept their dare and win it all' },
  ],
  find: { moments: look(cfg, shots) },
});

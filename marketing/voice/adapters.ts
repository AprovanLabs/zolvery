// Stand-ins for the labeled moves mini mode will supply. Each adapter reads only
// the player's own view and proposes moves; the rules then drop illegal ones.
// @ts-nocheck
import { cardName, suitName, SUITS, rankValue, isRed, sumDice } from 'zolvery';
import * as ur from '../../games/royal-game-of-ur/track';
import * as mancala from '../../games/mancala/pits';
import * as eights from '../../games/crazy-eights/table';
import * as euchre from '../../games/euchre/rules';
import * as liar from '../../games/liars-dice/rules';
import * as yacht from '../../games/yacht-dice/sheet';
import * as up from '../../games/upslope/rules';
import * as ck from '../../games/checkers/board';

const card = (c, verb = 'Play', move = ['play', c], more = []) => ({
  move, label: `${verb} ${cardName(c)}`, value: rankValue(c), kind: 'card',
  about: [`${c[0] === 'T' ? '10' : c[0]} of ${suitName(c[1])}`, isRed(c) ? 'red card' : 'black card', ...more],
});
const trick = (t, names) => (t.length ? 'On the table: ' + t.map((p) => `${names[p.seat]} played ${cardName(p.card)}`).join(', ') : 'Nothing played yet, you lead.');
const next = (label) => ({ move: ['next'], label });

export const adapters = {
  'royal-game-of-ur': (s, me) => {
    const roll = sumDice(s.dice);
    const list = ur.choices(s.sides, me, roll);
    const onBoard = list.filter((f) => f > 0);
    return {
      context: `You rolled ${roll}. ${s.sides[me][0]} of your pieces wait off the board, ${s.sides[me][15]} are home.`,
      moves: list.map((from) => {
        const to = ur.landing(s.sides, me, from, roll);
        const hit = ur.isShared(to) && s.sides[1 - me][to] > 0;
        const about = [];
        if (hit) about.push('captures an opponent piece, sends it back to the start');
        if (ur.isRosette(to)) about.push('lands on a rosette (flower), roll again');
        if (to === 8) about.push('safe center rosette');
        if (to === 15) about.push('finishes, bears off, scores a piece');
        if (from < 5 && ur.isShared(to)) about.push('enters the shared middle row');
        if (from <= 12 && to > 12 && to < 15) about.push('leaves the middle row for safety');
        if (from > 0 && onBoard.length > 1) {
          if (from === onBoard[onBoard.length - 1]) about.push('your leading piece, furthest along');
          if (from === onBoard[0]) about.push('your rearmost piece on the board');
        }
        const where = from === 0 ? 'off the board' : `square ${from} (${from < 5 ? 'your starting lane' : from <= 12 ? 'middle row' : 'home lane'}${ur.isRosette(from) ? ', on a rosette' : ''})`;
        const label = from === 0 ? 'Bring in a new piece' : to === 15 ? 'Bring a piece home' : hit ? 'Capture their piece' : ur.isRosette(to) ? 'Land on the rosette' : `Move from square ${from} to ${to}`;
        return { move: ['move', from], label, about: [`piece ${where} to ${to === 15 ? 'home' : 'square ' + to}`, ...about] };
      }),
    };
  },
  mancala: (s, me) => ({
    context: `Your store holds ${s.ring[mancala.storeOf(me)]}.`,
    moves: mancala.choices(s.ring, me).map((at) => {
      const n = s.ring[at], i = at % 7;
      const r = mancala.sow([...s.ring], me, at);
      return {
        move: ['sow', at], label: `Sow ${n} stone${n > 1 ? 's' : ''} from pit ${i + 1}`, value: n, kind: 'pit', slot: [i, 6],
        about: [`pit number ${i + 1} holding ${n}`, r.again && 'ends in your store, extra turn', r.captured && `captures ${r.captured} stones`, i === 5 && 'next to your store'].filter(Boolean),
      };
    }),
  }),
  'crazy-eights': (v) => {
    const top = eights.topOf(v);
    return {
      context: `Top card ${cardName(top)}, suit in play ${suitName(v.suit)}.`,
      moves: [
        ...v.cards.flatMap((c) => (eights.isEight(c) ? SUITS.map((su) => ({ ...card(c, 'Play', ['play', { card: c, suit: su }], [`wild eight, changes suit to ${suitName(su)}`]), label: `${cardName(c)}, call ${suitName(su)}` })) : [card(c, 'Play', ['play', { card: c }])])),
        { move: ['draw'], label: 'Draw a card', about: ['take from the deck, pick up'] },
        next('Next hand'),
      ],
    };
  },
  carryover: (v, me, names) => ({
    context: `This trick is worth ${v.prize}. ${trick(v.trick, names)}`,
    moves: [...v.cards.map((c) => card(c)), next('Next hand')],
  }),
  euchre: (v, me, names) => ({
    context: v.phase === 'order' ? `Turned-up card ${cardName(v.up)}. Dealer is ${v.dealer === me ? 'you' : names[v.dealer]}.` : v.phase === 'name' ? `Name a trump suit other than ${suitName(v.up[1])}.` : `Trump is ${v.trump ? suitName(v.trump) : 'unset'}. ${v.phase === 'discard' ? 'Discard one card.' : trick(v.trick, names)}`,
    moves: [
      { move: ['pass'], label: 'Pass', about: ['skip, decline'] },
      ...SUITS.flatMap((su) => [false, true].map((alone) => ({
        move: ['make', [su, alone]],
        label: (v.phase === 'order' ? `Order up ${suitName(su)}` : `Call ${suitName(su)}`) + (alone ? ' alone' : ''),
        about: [v.phase === 'order' ? `have the dealer pick it up, ${suitName(su)} trump` : `make ${suitName(su)} trump`, alone ? 'go alone without partner' : 'with partner'],
      }))),
      ...v.cards.map((c) => card(c, 'Discard', ['discard', c])),
      ...v.cards.map((c) => card(c, 'Play', ['play', c], v.trump && euchre.trumpsIn([c], v.trump) ? ['trump card'] : [])),
      next('Next hand'),
    ],
  }),
  'liars-dice': (v, me, names) => {
    const t = liar.top(v), all = liar.sum(v.left);
    const W = ['', 'one', 'two', 'three', 'four', 'five', 'six'];
    const face = (n, f) => (n === 1 ? W[f] : f === 6 ? 'sixes' : W[f] + 's');
    const moves = [];
    for (const f of liar.FACES) {
      const lo = liar.least(t, f);
      for (let n = lo; n <= Math.min(all, lo + 5); n++) moves.push({ move: ['bid', [n, f]], label: `Bid ${n} ${face(n, f)}`, about: [`${n} x ${f}`, n === lo && 'smallest raise on this face'].filter(Boolean) });
    }
    return {
      context: `Your dice: ${v.dice.join(', ')}. ${t ? `Current bid ${t.count} ${face(t.count, t.face)}.` : 'You open the bidding.'}`,
      moves: [{ move: ['call'], label: 'Call liar', about: ['challenge the bid, I doubt it, bluff'] }, ...moves, next('Next round')],
    };
  },
  'yacht-dice': (v, me) => {
    if (!v.rolls) return { context: 'Start of your turn.', moves: [{ move: ['roll', []], label: 'Roll the dice' }] };
    const sc = yacht.scores(v.dice);
    const moves = yacht.CATEGORIES.map((c, i) => ({ move: ['score', c.id], label: `Score ${sc[i]} in ${c.name}`, value: sc[i], kind: 'box', about: [sc[i] === 0 && 'scratch, take a zero'].filter(Boolean) }));
    const idx = [0, 1, 2, 3, 4];
    moves.push({ move: ['roll', []], label: 'Reroll all five', about: ['keep nothing, roll again'] });
    for (let f = 1; f <= 6; f++) {
      const k = idx.filter((i) => v.dice[i] === f);
      if (k.length) moves.push({ move: ['roll', k], label: `Keep the ${f}s and reroll`, about: [`hold ${k.length} dice showing ${f}`] });
    }
    const uniq = idx.filter((i) => v.dice.indexOf(v.dice[i]) === i).sort((a, b) => v.dice[a] - v.dice[b]);
    if (uniq.length >= 3 && uniq.length < 5) moves.push({ move: ['roll', uniq], label: `Keep ${uniq.map((i) => v.dice[i]).join(' ')} and reroll`, about: ['keep one of each for a straight'] });
    const pairs = idx.filter((i) => v.dice.filter((d) => d === v.dice[i]).length >= 2);
    if (new Set(pairs.map((i) => v.dice[i])).size === 2) moves.push({ move: ['roll', pairs], label: 'Keep both pairs and reroll', about: [`keep ${pairs.map((i) => v.dice[i]).join(' ')}`] });
    return { context: `Dice: ${v.dice.join(', ')}. ${3 - v.rolls} rolls left.`, moves };
  },
  upslope: (s, me) => ({
    context: `Your last tile is ${up.step(s, me) || 'none yet'}.`,
    moves: up.choices(s).map((i) => {
      const t = up.top(s.stacks[i]), g = up.gain(t, up.step(s, me));
      return { move: ['take', i], label: `Take the ${t}`, value: t, kind: 'tile', slot: [i, 5], about: [`stack ${i + 1}`, g ? `scores ${g} points` : 'scores nothing, steps down'] };
    }),
  }),
  checkers: (s, me) => ({
    context: '',
    grid: [8, 8],
    moves: ck.legalMoves(s.board, me).map((p) => {
      const a = p.path[0], b = p.path[p.path.length - 1];
      const what = ck.isKing(s.board[a]) ? 'king' : 'piece';
      const n = p.taken.length;
      return {
        move: ['move', p.path], label: n ? `Jump ${n > 1 ? n + ' pieces ' : ''}to ${ck.G.name(b)}` : `Move ${ck.G.name(a)} to ${ck.G.name(b)}`,
        from: [ck.G.row(a), ck.G.col(a)], to: [ck.G.row(b), ck.G.col(b)],
        about: [`${what} on ${ck.G.name(a)} to ${ck.G.name(b)}`, n && `captures ${n}`, ck.crowns(s.board[a], b) && 'becomes a king, crowned'].filter(Boolean),
      };
    }),
  }),
};

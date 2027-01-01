// Stand-ins for the labeled moves mini mode will supply. Each adapter reads only
// the player's own view and proposes moves; the rules then drop illegal ones.
// `spots` says where a move shows on the board (see take.ts).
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
  move, label: `${verb} the ${'JQKA'.includes(c[0]) ? cardName(c).toLowerCase() : `${c[0] === 'T' ? '10' : c[0]} of ${suitName(c[1]).toLowerCase()}`}`, value: rankValue(c), kind: 'card',
  about: [`${c[0] === 'T' ? '10' : c[0]} of ${suitName(c[1])}`, isRed(c) ? 'red card' : 'black card', ...more],
});
const trick = (t, names) => (t.length ? 'On the table: ' + t.map((p) => `${names[p.seat]} played ${cardName(p.card)}`).join(', ') : 'Nothing played yet, you lead.');
const next = (label) => ({ move: ['next'], label });
const cell = (i) => `[data-cell="${i}"]`;
const urCell = (at) => { const { along, lane } = at === 0 ? { along: 4, lane: 0 } : at === 15 ? { along: 5, lane: 0 } : ur.cellOf(at); return cell((lane ? 1 : 2) * 8 + along); };
const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const plural = (n, w) => `${NUM[n] ?? n} ${w}${n === 1 ? '' : 's'}`;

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
        const which = onBoard.length < 2 ? 'your piece' : from === onBoard.at(-1) ? 'your front piece' : from === onBoard[0] ? 'your back piece' : 'your middle piece';
        const label = from === 0 ? 'Bring in a new piece' : to === 15 ? 'Bring a piece home' : hit ? 'Capture their piece' : ur.isRosette(to) ? 'Land on the rosette'
          : from < 5 && ur.isShared(to) ? 'Move into the middle' : from <= 12 && to > 12 ? 'Move to safety' : `Move ${which}`;
        const via = [];
        for (let k = from + 1; from > 0 && k < to && to < 15; k++) via.push(urCell(k));
        return { move: ['move', from], label, about: [`piece ${where} to ${to === 15 ? 'home' : 'square ' + to}`, ...about], spots: { from: urCell(from), to: urCell(to), via } };
      }),
    };
  },
  mancala: (s, me) => ({
    context: `Your store holds ${s.ring[mancala.storeOf(me)]}.`,
    moves: mancala.choices(s.ring, me).map((at) => {
      const n = s.ring[at], i = at % 7;
      const r = mancala.sow([...s.ring], me, at);
      return {
        move: ['sow', at], label: r.again ? 'Sow for another turn' : r.captured ? `Capture ${plural(r.captured, 'stone')}` : `Sow ${plural(n, 'stone')}`, value: n, kind: 'pit', slot: [i, 6],
        spots: { from: `[data-place="${at}"]`, to: `[data-place="${r.end}"]`, round: true },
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
      moves: [{ move: ['call'], label: 'Call their bluff', about: ['call liar, challenge the bid, I doubt it, bluff'], spots: { to: '.l-big' } }, ...moves.map((m) => ({ ...m, spots: { to: '.l-big' } })), next('Next round')],
    };
  },
  'yacht-dice': (v, me) => {
    if (!v.rolls) return { context: 'Start of your turn.', moves: [{ move: ['roll', []], label: 'Roll the dice', spots: { to: '.y-dice' } }] };
    const sc = yacht.scores(v.dice);
    const moves = yacht.CATEGORIES.map((c, i) => ({ move: ['score', c.id], label: `Score ${sc[i]} in ${c.name}`, value: sc[i], kind: 'box', about: [sc[i] === 0 && 'scratch, take a zero'].filter(Boolean), spots: { to: `.y-row[aria-label^="${c.name},"]` } }));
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
    for (const m of moves) if (m.move[0] === 'roll') {
      const [to, ...also] = m.move[1].length ? m.move[1].map((i) => `.y-slot:nth-child(${i + 1})`) : ['.y-dice'];
      m.spots = { to, also };
    }
    return { context: `Dice: ${v.dice.join(', ')}. ${3 - v.rolls} rolls left.`, moves };
  },
  upslope: (s, me) => ({
    context: `Your last tile is ${up.step(s, me) || 'none yet'}.`,
    moves: up.choices(s).map((i) => {
      const t = up.top(s.stacks[i]), g = up.gain(t, up.step(s, me));
      return { move: ['take', i], label: `Take the ${t}`, value: t, kind: 'tile', slot: [i, 5], about: [`stack ${i + 1}`, g ? `scores ${g} points` : 'scores nothing, steps down'], spots: { to: `.u-stack[data-at="${i}"] > b` } };
    }),
  }),
  checkers: (s, me) => {
    const all = ck.legalMoves(s.board, me), cols = all.map((p) => ck.G.col(p.path[0]));
    const side = (a) => {
      const c = ck.G.col(a);
      if (ck.isKing(s.board[a])) return 'your king';
      if (Math.min(...cols) === Math.max(...cols)) return 'your piece';
      return c === Math.min(...cols) ? 'your left piece' : c === Math.max(...cols) ? 'your right piece' : 'a middle piece';
    };
    return {
    context: '',
    grid: [8, 8],
    moves: all.map((p) => {
      const a = p.path[0], b = p.path[p.path.length - 1];
      const what = ck.isKing(s.board[a]) ? 'king' : 'piece';
      const n = p.taken.length, way = ck.G.col(b) < ck.G.col(a) ? 'left' : 'right';
      return {
        move: ['move', p.path], ...(n > 1 ? { done: `${n === 2 ? 'Double' : n === 3 ? 'Triple' : 'Multi'} jumped` } : {}), label: n > 1 ? `${n === 2 ? 'Double' : n === 3 ? 'Triple' : 'Multi'} jump` : n ? `Jump ${way}` : ck.crowns(s.board[a], b) ? 'Make a king' : `Move ${side(a)} ${way}`,
        spots: { from: cell(a), to: cell(b), via: p.path.slice(1, -1).map(cell) },
        from: [ck.G.row(a), ck.G.col(a)], to: [ck.G.row(b), ck.G.col(b)],
        about: [`${what} on ${ck.G.name(a)} to ${ck.G.name(b)}`, n && `captures ${n}`, ck.crowns(s.board[a], b) && 'becomes a king, crowned'].filter(Boolean),
      };
    }),
    };
  },
};

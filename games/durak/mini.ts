import {
  boutCards,
  boutTargets,
  cardName,
  countOf,
  defineMini,
  isRed,
  MINI_SUITS,
  type MiniMove,
  type MiniPart,
  miniBouts,
  miniShed,
  miniShedRecap,
  type PlayingCard,
  shedPlace,
  sortByTrump,
  suitName,
  suitSymbol,
} from 'zolvery';
import * as r from './rules';

const low = (c: PlayingCard) => cardName(c).toLowerCase();

export default defineMini<r.View>({
  accent: 'rose',
  watch: false,
  players: 2,
  things: {
    take: { icon: 'draw', aliases: ['pick up', 'take the cards', 'give up'] },
    done: { icon: 'pass', aliases: ['done', 'stop attacking', 'beaten'] },
    trump: { about: ['beats any card of another suit'] },
  },
  view(v, ctx) {
    const { me, myTurn, result, watching } = ctx;
    if (v.over)
      return miniShedRecap(
        ctx,
        v.over.map((h) => sortByTrump(h, v.trump)),
        v.out,
      );
    const cards = sortByTrump(v.cards, v.trump);
    const guard = r.defending(v);
    const can = r.beatsWith(v.trump);
    const options = guard ? [] : r.attacks(v, cards);
    const past = !v.bouts.length && v.last ? v.last : null;
    const pile = boutCards(v.bouts).length;
    const t = miniBouts(ctx, {
      hand: cards,
      bouts: past ? past.bouts : v.bouts,
      past: !!past,
      can: guard ? can : undefined,
      defend: (c, i) => ['defend', [c, i]],
      attack: (c) =>
        guard
          ? r.canPassOn(v, v.left, c)
            ? ['pass-on', c]
            : null
          : options.includes(c)
            ? ['attack', c]
            : null,
      verb: guard ? 'Pass on the attack with' : undefined,
      choice: 'Pass it on',
      face: (c) => (c[1] === v.trump ? { card: c, a11y: { thing: 'trump' } } : c),
      about: (c) => [c[1] === v.trump && 'trump'],
      most: 4,
      holds: r.HAND,
      tags: v.left.length > 2,
    });
    const stuck = guard && !t.moves.length;
    const news = !past
      ? ''
      : past.taken === null
        ? `{${past.defender}} beat off the attack`
        : `{${past.taken}} took ${countOf(boutCards(past.bouts).length, 'card')}`;
    const open = v.bouts.find((b) => b.defense == null)?.attack;

    let prompt = news;
    let brief = past ? (past.taken === null ? 'Beaten off' : 'Cards taken') : '';
    if (myTurn && !result) {
      if (guard) {
        prompt = stuck
          ? `Nothing beats the ${low(open!)}`
          : `Beat the ${low(open!)} or take ${pile === 1 ? 'it' : 'all'}`;
        brief = stuck ? 'Nothing beats it' : 'Beat it or take it';
      } else if (!v.bouts.length) {
        prompt = news ? `${news}. Your attack` : 'Attack with any card';
        brief = 'Your attack';
      } else if (v.taking) {
        prompt = `{${v.defender}} {${v.defender}:are|is} taking. Add more?`;
        brief = 'Add more?';
      } else {
        prompt = 'Add a matching rank, or finish';
        brief = 'Add a match?';
      }
    } else if (!watching && shedPlace(v.out, me)) {
      prompt = 'You got out';
      brief = prompt;
    } else if (v.taking) {
      prompt = `{${v.defender}} {${v.defender}:are|is} taking the cards`;
      brief = 'Taking cards';
    }

    const id = guard || (!v.bouts.length && v.defender === me) ? 'take' : 'done';
    const moves: MiniMove[] = t.moves.slice();
    if (myTurn && guard)
      moves.push({
        to: 'act:take',
        move: ['take'],
        a11y: {
          label: `Take ${countOf(pile, 'card')}`,
          thing: 'take',
          about: ['you skip your next attack'],
          caution: stuck ? false : `Picks up ${countOf(pile, 'card')}`,
        },
      });
    else if (myTurn && v.bouts.length)
      moves.push({
        to: 'act:done',
        move: ['done'],
        a11y: { label: 'Stop attacking', thing: 'done', caution: false },
      });

    const parts: MiniPart[] = [
      {
        optional: true,
        a11y: 'Trumps and stock',
        stats: [
          {
            label: 'Trumps',
            mark: MINI_SUITS[v.trump],
            tone: isRed(v.trump) ? 'bad' : undefined,
            a11y: {
              label: `Trumps are ${suitName(v.trump)}`,
              about: [v.stock > 0 && `the ${low(v.under)} lies under the stock`],
            },
          },
          { label: 'Stock', value: v.stock, a11y: `${countOf(v.stock, 'card')} in the stock` },
        ],
      },
    ];
    if (v.left.length > 2)
      parts.push(
        miniShed(ctx, v.left, v.out, {
          turn: v.turn,
          about: (s) => s === v.defender && 'defending',
        }),
      );
    parts.push(...t.parts);
    if (!watching && !result && !shedPlace(v.out, me))
      parts.push({
        id: 'act',
        choices: {
          most: 1,
          items: [
            id === 'take'
              ? { id, label: pile > 1 ? `Take ${pile} cards` : 'Take card', main: stuck && myTurn }
              : { id, label: 'Done attacking' },
          ],
        },
      });
    return {
      scores: v.left,
      unit: 'cards',
      prompt:
        cards.length > 10 ? `${prompt ? `${prompt} · ` : ''}Trumps ${suitSymbol(v.trump)}` : prompt,
      brief: brief || undefined,
      a11y: {
        label: `{${v.defender}} {${v.defender}:are|is} defending. ${countOf(v.bouts.length, 'attack')} of ${v.limit} on the table`,
        about: [
          `trumps are ${suitName(v.trump)}`,
          `${countOf(v.stock, 'card')} in the stock`,
          news,
          v.taking && `{${v.defender}} gave up defending`,
          myTurn &&
            guard &&
            cards.some((c) => boutTargets(v.bouts, c, can).length) &&
            'you can beat it',
        ],
      },
      parts,
      moves,
    };
  },
});

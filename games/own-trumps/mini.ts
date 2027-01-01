import {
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
  nextInPlay,
  type PlayingCard,
  rankLabel,
  shedPlace,
  sortByTrump,
  suitName,
  suitOf,
  suitSymbol,
} from 'zolvery';
import * as r from './rules';

const low = (c: PlayingCard) => cardName(c).toLowerCase();
const short = (c: PlayingCard) => `${rankLabel(c)}${suitSymbol(suitOf(c))}`;

export default defineMini<r.View>({
  accent: 'sea',
  watch: false,
  players: 2,
  things: {
    take: { icon: 'draw', aliases: ['pick up', 'take the cards', 'give up'] },
    trump: { about: ['one of your trumps, beats any card of another suit'] },
  },
  view(v, ctx) {
    const { me, myTurn, result, watching } = ctx;
    if (v.over)
      return miniShedRecap(
        ctx,
        v.over.map((h, i) => sortByTrump(h, v.trumps[i])),
        v.out,
      );
    const mine = v.trumps[me];
    const cards = sortByTrump(v.cards, mine);
    const free = v.free || !v.top;
    const next = nextInPlay(me, v.left.length, v.out);
    const theirs = v.trumps[next];
    const price = free ? 0 : r.cost(v.top!, v.size, mine);
    const taken = v.peek.slice(v.peek.length - price).reverse();
    const beneath = v.peek.length > price ? v.peek[0] : null;
    const top = v.pair[v.pair.length - 1];
    const t = miniBouts(ctx, {
      hand: cards,
      bouts: top ? [{ attack: top.card, by: top.by }] : [],
      can: free ? undefined : r.beatsWith(mine),
      defend: (c) => ['play', c],
      attack: (c) => (free ? ['play', c] : null),
      verb: 'Play',
      face: (c) => (c[1] === mine ? { card: c, a11y: { thing: 'trump' } } : c),
      about: (c) => [
        c[1] === mine && 'your trump',
        free && c[1] === theirs && `one of {${next}'s} trumps`,
        free && c === `A${theirs}` && `makes {${next}} take the whole pile`,
      ],
      most: 1,
      holds: Math.ceil(36 / v.left.length),
      tags: v.left.length > 2,
      label: 'Top of the pile',
    });
    const stuck = !free && !t.moves.length;
    const last = v.steps[v.steps.length - 1];
    const news = !last
      ? ''
      : last.card
        ? `{${last.seat}} played the ${low(last.card)}`
        : `{${last.seat}} took ${countOf(last.took, 'card')}`;

    let prompt = news;
    let brief = '';
    if (myTurn && !result) {
      if (free) {
        prompt =
          cards.length === 1
            ? 'Play your last card'
            : `Play any card. They trump with ${suitName(theirs)}`;
        brief = cards.length === 1 ? prompt : `Any card. They trump ${suitName(theirs)}`;
      } else if (stuck) {
        prompt = `Nothing beats the ${low(v.top!)}`;
        brief = 'Nothing beats it';
      } else {
        prompt = `Beat it or take ${price}. Your trumps: ${suitName(mine)}`;
        brief = `Beat or take. Trumps: ${suitName(mine)}`;
      }
    } else if (!watching && shedPlace(v.out, me)) {
      prompt = 'You got out';
      brief = prompt;
    }

    const moves: MiniMove[] = t.moves.slice();
    if (myTurn && !free)
      moves.push({
        to: 'act:take',
        move: ['take'],
        a11y: {
          label: `Take ${countOf(price, 'card')}`,
          thing: 'take',
          about: [
            `takes ${taken
              .slice(0, 4)
              .map((c) => `the ${low(c)}`)
              .join(', ')}${taken.length > 4 ? ' and more' : ''}`,
            beneath ? `leaves the ${low(beneath)} on top` : 'empties the pile',
          ],
          caution: stuck ? false : `Picks up ${countOf(price, 'card')}`,
        },
      });

    const parts: MiniPart[] = [
      {
        optional: true,
        a11y: 'Trumps',
        stats: [
          {
            label: 'Your trumps',
            mark: MINI_SUITS[mine],
            tone: isRed(mine) ? 'bad' : undefined,
            a11y: `Your trumps are ${suitName(mine)}`,
          },
          {
            label: 'Their trumps',
            mark: MINI_SUITS[theirs],
            tone: isRed(theirs) ? 'bad' : undefined,
            a11y: `{${next}'s} trumps are ${suitName(theirs)}`,
          },
          { label: 'Pile', value: v.size, a11y: `${countOf(v.size, 'card')} on the pile` },
        ],
      },
    ];
    if (v.left.length > 2)
      parts.push(
        miniShed(ctx, v.left, v.out, {
          turn: v.turn,
          tag: (s) => `${suitSymbol(v.trumps[s])} ${countOf(v.left[s], 'card')}`,
          about: (s) => `trumps with ${suitName(v.trumps[s])}`,
        }),
      );
    parts.push(...t.parts);
    if (!watching && !result && !shedPlace(v.out, me))
      parts.push({
        id: 'act',
        choices: {
          most: 1,
          items: [
            {
              id: 'take',
              label: price && myTurn ? `Take ${countOf(price, 'card')}` : 'Take cards',
              main: stuck && myTurn,
            },
          ],
        },
      });
    return {
      scores: v.left,
      unit: 'cards',
      prompt,
      brief: brief || undefined,
      a11y: {
        label: v.top
          ? `The ${low(v.top)} tops a pile of ${countOf(v.size, 'card')}`
          : 'The pile is empty',
        about: [
          `your trumps are ${suitName(mine)}`,
          `{${next}'s} trumps are ${suitName(theirs)}`,
          news,
          taken.length > 0 && `taking picks up ${taken.slice(0, 5).map(short).join(' ')}`,
        ],
      },
      parts,
      moves,
    };
  },
});

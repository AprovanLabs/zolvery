import {
  aceLow,
  cardName,
  defineMini,
  MINI_SUITS,
  type MiniMove,
  type MiniPart,
  type MiniTap,
  miniButton,
  type PlayingCard,
  type Suit,
  sortHand,
  suitName,
} from 'zolvery';
import { canDraw, handSize, isEight, playable, topOf, total, type View } from './table';

const ORDER: Suit[] = ['S', 'H', 'C', 'D'];
const title = (s: Suit) => suitName(s)[0].toUpperCase() + suitName(s).slice(1);
const cardsText = (n: number) => `${n} card${n === 1 ? '' : 's'}`;
const sorted = (cards: readonly PlayingCard[]) => sortHand(cards, { low: true, power: aceLow });

export default defineMini<View>({
  order: 4,
  players: 3,
  accent: 'sea',
  things: {
    eight: { about: ['wild card', 'changes the suit'], aliases: ['wild', 'crazy eight'] },
    stock: { aliases: ['stock', 'deck', 'draw pile'] },
  },
  view(v, { me, myTurn, result, seats }) {
    const score = v.target ? { scores: v.scores, unit: 'points' } : {};
    const top = topOf(v);
    if (v.scored) {
      const { winner, points, hands } = v.scored;
      const next = miniButton('Next hand', ['next'], 'next', 'Start the next hand');
      const held = hands.flatMap((h, seat) =>
        h.length
          ? [
              {
                seat,
                value: total(h),
                cards: sorted(h).slice(0, 24),
                a11y: `{${seat}'s} cards, ${total(h)} points`,
              },
            ]
          : [],
      );
      return {
        ...score,
        prompt: `{${winner}} won the hand${v.target ? ` for ${points}` : ''}`,
        a11y: `{${winner}} won the hand`,
        parts: [
          ...(held.length
            ? [{ a11y: 'Cards left over', table: { piles: held, look: 'rows' as const } }]
            : []),
          ...(result ? [] : [next.part]),
        ],
        moves: next.moves,
      };
    }
    const cards = sorted(v.cards);
    const options = myTurn ? playable(cards, top, v.suit) : [];
    const drawable = canDraw(v, v.stock);
    const moves: MiniMove[] = cards.flatMap((card, i): MiniTap[] => {
      if (!options.includes(card)) return [];
      const to = `hand:${i}`;
      const what = `Play the ${cardName(card).toLowerCase()}`;
      if (!isEight(card) || cards.length === 1)
        return [
          {
            to,
            move: ['play', { card }],
            a11y: {
              label: what,
              about: [
                cards.length === 1
                  ? 'your last card, wins the hand'
                  : `leaves ${cardsText(cards.length - 1)}`,
              ],
            },
          },
        ];
      return ORDER.map((suit) => ({
        to,
        move: ['play', { card, suit }],
        label: title(suit),
        mark: MINI_SUITS[suit],
        ask: 'Name a suit',
        a11y: {
          label: `${what} and name ${suitName(suit)}`,
          thing: 'eight',
          about: [
            `you hold ${cards.filter((c) => c[1] === suit && c !== card).length} more ${suitName(suit)}`,
          ],
        },
      }));
    });
    if (myTurn && !options.length)
      moves.push({
        to: 'table:stock',
        move: ['draw'],
        a11y: drawable
          ? { label: 'Draw up to three cards', about: ['stops at the first card that fits'] }
          : 'Pass',
      });

    const last = v.turns[v.turns.length - 1];
    const news = !last
      ? ''
      : last.card
        ? isEight(last.card)
          ? `{${last.seat}} named ${suitName(last.suit)}`
          : `{${last.seat}} played the ${cardName(last.card).toLowerCase()}`
        : last.drew
          ? `{${last.seat}} drew ${cardsText(last.drew)}`
          : `{${last.seat}} passed`;
    const rank = cardName(top).split(' ')[0].toLowerCase();
    const prompt = !myTurn
      ? news
      : v.found
        ? 'You drew a card that fits'
        : !options.length
          ? drawable
            ? 'Nothing fits. Draw from the stock'
            : 'Nothing fits. Pass'
          : `Match ${suitName(v.suit)} or ${/^(eight|ace)$/.test(rank) ? 'an' : 'a'} ${rank}`;
    const others = Array.from({ length: seats - 1 }, (_, k) => (me + 1 + k) % seats);
    const parts: MiniPart[] = [
      {
        optional: true,
        a11y: 'Opponents',
        roster: {
          look: 'strip',
          players: others.map((seat) => ({
            seat,
            tag: cardsText(v.left[seat]),
            on: v.turn === seat,
            a11y: `{${seat}}, ${cardsText(v.left[seat])} left`,
          })),
        },
      },
      {
        a11y: 'Table',
        table: {
          look: 'row',
          piles: [
            {
              id: 'stock',
              card: drawable ? { back: true } : null,
              count: v.stock,
              label: drawable ? 'Draw' : 'Pass',
              a11y: `Stock, ${cardsText(v.stock)}`,
            },
            {
              id: 'pile',
              card: top,
              count: v.pile.length,
              label: 'Pile',
              seat: last?.card ? last.seat : undefined,
              a11y: `Discard pile, ${cardName(top)} on top`,
            },
            {
              id: 'suit',
              card: {
                mark: MINI_SUITS[v.suit],
                tone: v.suit === 'H' || v.suit === 'D' ? 'bad' : 'light',
              },
              label: title(v.suit),
              a11y: `Suit in play: ${suitName(v.suit)}`,
            },
          ],
        },
      },
      {
        a11y: 'Your hand',
        hand: {
          cards: cards.map((card) => ({
            card,
            a11y: { value: aceLow(card), thing: isEight(card) ? 'eight' : undefined },
          })),
          most: handSize(seats) + 1,
        },
      },
    ];
    return {
      ...score,
      prompt,
      a11y: {
        label: `${title(v.suit)} in play, ${cardName(top).toLowerCase()} on top`,
        about: [news],
      },
      parts,
      moves,
    };
  },
});

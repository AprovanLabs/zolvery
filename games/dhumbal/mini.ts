import {
  cardName,
  countOf,
  type DrawFrom,
  defineMini,
  type MiniMove,
  type MiniPart,
  type PlayingCard,
  suitName,
  suitOf,
} from 'zolvery';
import { HAND, PENALTY, type Round, sorted, throws, total, turns, type View, worth } from './rules';

const low = (c: PlayingCard) => cardName(c).toLowerCase();
const rank = (c: PlayingCard) => low(c).split(' ')[0];
const many = (c: PlayingCard) => (rank(c) === 'six' ? 'sixes' : `${rank(c)}s`);
const NUMBERS = ['', 'one', 'two', 'three', 'four', 'five'];

function named(cards: readonly PlayingCard[]) {
  if (cards.length === 1) return `the ${low(cards[0])}`;
  if (cards[0][0] === cards[1][0]) return `${NUMBERS[cards.length]} ${many(cards[0])}`;
  return `the ${rank(cards[0])} to ${rank(cards[cards.length - 1])} of ${suitName(suitOf(cards[0]))}`;
}

function told(r: Round) {
  if (r.caller === null) return 'Nobody showed, so the lowest hand won';
  if (r.winners.includes(r.caller)) return `{${r.caller}} showed and won the round`;
  return `{${r.winners[0]}} undercut {${r.caller}}`;
}

export default defineMini<View>({
  players: 3,
  accent: 'clay',
  scored: true,
  lines: 2,
  settings: { rounds: '3' },
  things: {
    jack: { about: ['jacks are worth nothing'] },
    stock: { aliases: ['stock', 'deck', 'draw pile'] },
    show: {
      about: [`a tie or a lower hand costs you ${PENALTY}`],
      aliases: ['call', 'knock', 'dhumbal', 'end the round'],
      icon: 'challenge',
    },
  },
  view(v, { me, myTurn, result, seats, watching }) {
    const past = v.rounds[v.rounds.length - 1];
    if (result && past) {
      return {
        prompt: told(past),
        a11y: `${told(past)} in the last round`,
        parts: [
          {
            a11y: 'Hands in the last round',
            table: {
              look: 'rows',
              piles: past.hands.map((h, seat) => ({
                seat,
                value: `+${past.points[seat]}`,
                cards: sorted(h),
                won: past.winners.includes(seat),
                a11y: `{${seat}'s} cards, ${countOf(total(h))}, scored ${past.points[seat]}`,
              })),
            },
          },
        ],
      };
    }
    const cards = sorted(v.cards);
    const held = total(cards);
    const offers = turns.offers(v);
    const last = v.plays[v.plays.length - 1];
    const news = last
      ? `{${last.seat}} threw ${named(last.discarded)}${last.took ? ` and took the ${low(last.took)}` : ''}`
      : past
        ? told(past)
        : `Show at ${v.limit} points or fewer`;
    const face = (c: PlayingCard) => ({
      card: c,
      a11y: {
        value: worth(c),
        thing: c[0] === 'J' ? 'jack' : undefined,
        about: [c[0] !== 'J' && `worth ${worth(c)}`],
      },
    });
    const canShow = myTurn && held <= v.limit;

    const moves: MiniMove[] = [];
    if (myTurn) {
      const all = throws(cards);
      const source = (from: DrawFrom, submit: string, then: string) =>
        moves.push({
          pick: {
            submit,
            a11y: { label: `Throw cards and ${then}`, icon: from === 'stock' ? 'draw' : 'card' },
            sets: all.map((t) => {
              const left = held - total(t) + (from === 'stock' ? 0 : worth(from as PlayingCard));
              return {
                set: t.map((c) => `hand:${cards.indexOf(c)}`),
                move: ['play', { cards: t, from }],
                a11y: {
                  label: `Throw ${named(t)} and ${then}`,
                  value: total(t),
                  about: [
                    `throws ${countOf(total(t))}`,
                    from === 'stock'
                      ? `leaves ${left} before drawing`
                      : `leaves you ${countOf(left)}`,
                  ],
                },
              };
            }),
          },
        });
      source('stock', 'table:stock', 'draw');
      offers.forEach((c, i) => {
        source(c, `table:o${i}`, `take the ${low(c)}`);
      });
      if (canShow)
        moves.push({
          to: 'choices:show',
          move: ['show'],
          a11y: {
            label: `Show with ${countOf(held)}`,
            thing: 'show',
            caution: held > 0 && `If anyone holds ${held} or fewer, you take ${PENALTY}`,
          },
        });
    }

    const others = Array.from({ length: seats }, (_, k) => (me + k) % seats).filter(
      (s) => watching || s !== me,
    );
    const parts: MiniPart[] = [
      {
        optional: true,
        a11y: 'Opponents',
        roster: {
          look: 'strip',
          players: others.map((seat) => ({
            seat,
            tag: countOf(v.counts[seat], 'card'),
            on: v.turn === seat,
            a11y: `{${seat}}, ${countOf(v.counts[seat], 'card')}`,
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
              card: { back: true },
              count: v.stock,
              label: 'Draw',
              a11y: `Deck, ${countOf(v.stock, 'card')}`,
            },
            ...offers.map((c, i) => ({
              id: `o${i}`,
              card: face(c),
              label: 'Take',
              seat: last?.seat,
              a11y: `Discard, ${low(c)}, worth ${worth(c)}`,
            })),
          ],
        },
      },
    ];
    if (!watching) {
      parts.push({ a11y: 'Your hand', hand: { cards: cards.map(face), most: HAND } });
      if (myTurn && canShow)
        parts.push({
          choices: {
            items: [{ id: 'show', label: 'Show', value: held, main: true }],
          },
        });
    }
    const round = `Round ${Math.min(v.length, v.rounds.length + 1)} of ${v.length}`;
    return {
      prompt: myTurn
        ? last || past
          ? `${news}. You hold ${held}`
          : `You hold ${held}. Pick cards to throw, then draw`
        : news,
      a11y: {
        label: `${round}. ${news}.${watching ? '' : ` You hold ${countOf(held)}.`}`,
        about: [
          `players may show at ${v.limit} points or fewer`,
          'lowest score wins',
          ...others
            .slice(0, 3)
            .map((s) => `{${s}} {${s}:have|has} ${countOf(v.counts[s], 'card')}`),
        ],
      },
      parts,
      moves,
    };
  },
});

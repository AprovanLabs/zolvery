import {
  cardName,
  defineMini,
  type MiniMove,
  type MiniPart,
  type MiniPile,
  type PlayingCard,
  seatOrder,
} from 'zolvery';
import { effect, HAND, type Round, sorted, TOP, totals, type View } from './rules';

const low = (c: PlayingCard) => cardName(c).toLowerCase();
const THINGS: Record<string, string> = { A: 'ace', '4': 'four', '9': 'nine', T: 'ten', K: 'king' };
const told = (r: Round) => `{${r.loser}} had nothing to play at ${r.total}`;

export default defineMini<View>({
  players: 3,
  accent: 'sea',
  scored: true,
  lines: 2,
  things: {
    ace: { about: ['adds 1 or 11'] },
    four: { about: ['adds nothing and reverses play'], aliases: ['reverse'] },
    nine: { about: ['adds nothing'], aliases: ['pass'] },
    ten: { about: ['adds or takes away 10'] },
    king: { about: ['jumps to 99'] },
  },
  view(v, { me, myTurn, result, seats, watching }) {
    const past = v.rounds[v.rounds.length - 1];
    const face = (c: PlayingCard, total: number) => ({
      card: c,
      sub: effect(c, total, seats),
      a11y: { thing: THINGS[c[0]] },
    });
    if (result && past) {
      return {
        prompt: told(past),
        a11y: `${told(past)} in the last round`,
        parts: [
          { stats: [{ label: 'Total', value: past.total, of: TOP, look: 'meter' }] },
          {
            a11y: 'Last round',
            table: {
              look: 'rows',
              piles: [
                { seat: past.by, cards: past.pile, a11y: `Last cards, played by {${past.by}}` },
                {
                  seat: past.loser,
                  cards: sorted(past.hands[past.loser]),
                  dim: true,
                  a11y: `{${past.loser}'s} cards`,
                },
              ],
            },
          },
        ],
      };
    }
    const cards = sorted(v.cards);
    const last = v.plays[v.plays.length - 1];
    const top = v.pile[v.pile.length - 1];
    const news = last
      ? `{${last.seat}} played the ${low(last.discarded[0])}${
          last.discarded[0][0] === '4' && seats > 2 ? ' and reversed play' : ''
        }`
      : past
        ? told(past)
        : 'Stay at 99 or under';

    const moves: MiniMove[] = [];
    if (myTurn)
      cards.forEach((card, i) => {
        const open = totals(card, v.total);
        for (const to of open) {
          const d = to - v.total;
          const step = d < 0 ? `−${-d}` : `+${d}`;
          moves.push({
            to: `hand:${i}`,
            move: ['play', { card, to }],
            ...(open.length > 1 ? { label: `${step} to ${to}`, ask: 'Count it as' } : {}),
            a11y: {
              label: `Play the ${low(card)} to make ${to}`,
              thing: THINGS[card[0]],
              value: to,
              about: [
                d ? `${d < 0 ? 'takes away' : 'adds'} ${Math.abs(d)}` : 'keeps the total',
                card[0] === '4' && seats > 2 && 'reverses play',
              ],
            },
          });
        }
      });

    const order = seatOrder(seats, me);
    if (v.direction === -1) order.splice(1, seats, ...order.slice(1).reverse());
    const others = watching ? order : order.slice(1);
    const piles: MiniPile[] = [
      {
        id: 'stock',
        card: v.stock ? { back: true } : null,
        count: v.stock,
        label: 'Deck',
        a11y: `Deck, ${v.stock} cards`,
      },
      {
        id: 'total',
        card: { label: String(v.total), sub: 'of 99', tone: v.total >= 90 ? 'bad' : 'accent' },
        label: 'Total',
        a11y: { label: `Total ${v.total} of 99`, value: v.total },
      },
      {
        id: 'pile',
        card: top ?? null,
        label: 'Pile',
        seat: last?.seat,
        a11y: top ? `Pile, ${low(top)} on top` : 'Empty pile',
      },
    ];
    const parts: MiniPart[] = [
      {
        optional: true,
        a11y: 'Opponents in order of play',
        roster: {
          look: 'strip',
          players: others.map((seat) => ({
            seat,
            tag: String(v.scores[seat]),
            on: v.turn === seat,
            a11y: `{${seat}}, ${v.scores[seat]} points`,
          })),
        },
      },
      { a11y: 'Table', table: { look: 'row', piles } },
    ];
    if (!watching)
      parts.push({
        a11y: 'Your hand',
        hand: { cards: cards.map((c) => face(c, v.total)), most: HAND },
      });
    return {
      prompt: myTurn && !last && !past ? 'Play a card. Stay at 99 or under' : news,
      brief: `Total ${v.total}`,
      a11y: {
        label: `Round ${v.rounds.length + 1} of ${v.length}. ${news}. The total is ${v.total}.`,
        about: [
          `${TOP - v.total} left before 99`,
          seats > 2 &&
            `{${(v.turn + v.direction + seats) % seats}} {${(v.turn + v.direction + seats) % seats}:play|plays} next`,
        ],
      },
      parts,
      moves,
    };
  },
});

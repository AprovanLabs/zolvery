import {
  beats,
  cardName,
  defineMini,
  MINI_SUITS,
  type MiniCard,
  type MiniPart,
  type MiniStat,
  type MiniTap,
  miniBid,
  miniRecap,
  miniTrick,
  type PlayingCard,
  plainScore,
  seatOrder,
  signedScore,
  sortHand,
  suitName,
  suitOf,
  trickWinner,
} from 'zolvery';
import { bestSuit } from './bot';
import * as r from './rules';

const low = (c: PlayingCard) => cardName(c).toLowerCase();
const tricks = (n: number) => `${plainScore(n)} trick${Math.abs(n) === 1 ? '' : 's'}`;

export default defineMini<r.View>({
  watch: false,
  scored: true,
  players: 4,
  accent: 'sky',
  settings: { hands: '1' },
  things: {
    chase: { icon: 'up', about: ['gain a point per trick over your bid'] },
    dodge: { icon: 'down', about: ['gain a point per trick under your bid'] },
  },
  view(v, ctx) {
    const { me, myTurn, watching } = ctx;
    const order = seatOrder(v.seats, (me + 1) % v.seats);
    const handName = v.length > 1 ? `Hand ${v.hand} of ${v.length}` : 'One hand';
    const goal = v.mode === 'chase' ? 'chase tricks' : 'dodge tricks';
    const sides = seatOrder(v.seats).map((seat) => ({
      seat,
      a11y: {
        about: [
          v.phase === 'bid' && (v.bidders.includes(seat) ? 'has bid' : 'is still bidding'),
          v.bids.length > 0 && `bid ${plainScore(v.bids[seat])}`,
          v.phase === 'play' && `took ${tricks(v.tricks[seat])}`,
          v.bids.length > 0 && seat === v.top && 'top bidder',
        ],
      },
    }));
    const single = v.length === 1 && v.phase === 'play';
    const score = {
      sides,
      scores: single ? v.tricks : v.scores,
      unit: single ? 'tricks' : 'points',
    };

    if (v.scored) {
      const s = v.scored;
      const mine = s.change[me];
      return {
        ...score,
        ...miniRecap(ctx, {
          prompt: watching
            ? 'Hand over'
            : mine > 0
              ? `You gained ${mine}`
              : mine < 0
                ? `You lost ${-mine}`
                : 'You broke even',
          columns: ['Bid', 'Took'],
          rows: seatOrder(v.seats, me).map((seat) => ({
            seat,
            values: [s.bids[seat], s.tricks[seat]],
            change: s.change[seat],
            total: v.length > 1 ? v.scores[seat] : undefined,
            about: [seat === v.top && 'top bidder'],
          })),
          next: ['next'],
          nextLabel: `Deal hand ${v.hand + 1}`,
          about: [`everyone had to ${goal}`, `${suitName(v.trump!)} were trump`],
        }),
      };
    }

    const cards = sortHand(v.cards);
    const hand: MiniPart[] = watching ? [] : [{ a11y: 'Your hand', hand: { cards, most: 13 } }];
    const strip: MiniPart = {
      optional: myTurn,
      a11y: 'Bids',
      roster: {
        look: 'strip',
        players: order.map((seat) => ({
          seat,
          tag:
            v.phase === 'bid' ? (v.bidders.includes(seat) ? 'Ready' : '–') : `Bid ${v.bids[seat]}`,
          on: v.phase === 'shift' && seat === v.turn,
          a11y:
            v.phase !== 'bid'
              ? `{${seat}} bid ${v.bids[seat]}`
              : v.bidders.includes(seat)
                ? `{${seat}} has bid`
                : `{${seat}} is still bidding`,
        })),
      },
    };

    if (v.phase === 'bid') {
      const b = miniBid(ctx, {
        bids: r.BIDS,
        suits: (n) => r.bidSuits(cards, n, v.seats),
        bid: (n, suit) => ['bid', r.bidCard(cards, n, suit)!],
        prompt: 'Your secret bid?',
        near: cards.length ? Math.round(bestSuit(cards, v.seats).tricks) : undefined,
        about: (n, suit) => [
          suit && `bids with the ${low(r.bidCard(cards, n, suit)!)}`,
          suit && `makes ${suitName(suit)} trump if it is the highest bid`,
        ],
      });
      return {
        ...score,
        prompt: myTurn
          ? b.prompt
          : v.mine
            ? `You bid ${r.bidOf(v.mine)}. Waiting for the others`
            : 'Everyone is bidding',
        a11y: {
          label: `${handName}, secret bidding. ${v.bidders.length} of ${v.seats} bids in`,
          about: [
            v.mine && `you bid ${r.bidOf(v.mine)} with the ${low(v.mine)}`,
            'over 13 in all, everyone chases tricks',
            'under 13, everyone dodges them',
            'the highest bid sets trump',
          ],
        },
        parts: [strip, ...b.parts, ...hand],
        moves: b.moves,
      };
    }

    const trump = v.trump!;
    if (v.phase === 'shift') {
      const b = miniBid(ctx, {
        bids: r.SHIFTS,
        bid: (n) => ['shift', n],
        prompt: 'Bids total 13. Move them all',
        verb: 'Move bids',
        text: signedScore,
        caption: (n) => (n > 0 ? 'Chase' : 'Dodge'),
        about: (n) => [
          n > 0 ? 'everyone chases tricks' : 'everyone dodges tricks',
          `your bid becomes ${plainScore(v.bids[me] + n)}`,
        ],
      });
      return {
        ...score,
        prompt: myTurn ? b.prompt : `Bids total 13. {${v.turn}} decides`,
        a11y: {
          label: `${handName}. The bids add up to exactly 13`,
          about: [`${suitName(trump)} are trump`, `{${v.top}} bid highest`],
        },
        parts: [strip, ...b.parts, ...hand],
        moves: b.moves,
      };
    }

    const trick = r.laid(v);
    const rules = r.rulesFor(trump);
    const legal = r.legal(cards, trick, trump, v.broken);
    const hidden = v.trick.some((p) => !p.card);
    const led = trick[0] && suitOf(trick[0].card);
    const best = trickWinner(trick, rules);
    const closes = trick.length === v.seats - 1;
    const t = miniTrick(ctx, {
      hand: cards,
      trick,
      play: (card) => ['play', card],
      rules,
      legal,
      most: 13,
      last: v.lastTrick,
      about: (card, wins) => [
        closes && wins && (v.mode === 'chase' ? 'gains a point' : 'costs a point'),
        card[1] === trump && 'played face down',
      ],
    });
    const moves = hidden
      ? t.moves.map((m): MiniTap => {
          const card = (m as MiniTap).move![1] as PlayingCard;
          const wins = beats(card, best!.card, led, rules);
          return {
            ...m,
            a11y: {
              label: `Play the ${low(card)}`,
              icon: 'card',
              about: [
                card[1] === trump && 'trump, played face down',
                wins ? 'may beat the face-down trump' : 'would not win the trick',
                card[1] !== led && card[1] !== trump && 'off suit',
              ],
            },
          };
        })
      : t.moves;

    const past = !trick.length ? v.lastTrick : null;
    const shown: r.Laid[] = past ? past.plays : v.trick;
    const face = (p: r.Laid): MiniCard =>
      p.card ?? { back: true, a11y: `{${p.seat}} played a trump face down` };
    const row: MiniPart = watching
      ? {
          a11y: past ? 'Last trick' : 'Trick',
          table: {
            trick: shown.map((p) => ({ seat: p.seat, card: face(p) })),
            winner: past?.winner,
          },
        }
      : {
          a11y: past ? 'Last trick' : 'Trick',
          table: {
            look: 'row',
            most: v.seats,
            piles: order.map((seat) => {
              const k = shown.findIndex((p) => p.seat === seat);
              const p = shown[k];
              const won = past?.winner === seat;
              return {
                seat,
                card: p ? face(p) : null,
                won,
                label: `${v.tricks[seat]}/${plainScore(v.bids[seat])}`,
                a11y: {
                  label: !p
                    ? `{${seat}} has yet to play`
                    : p.card
                      ? `{${seat}} played the ${low(p.card)}`
                      : `{${seat}} played a trump face down`,
                  about: [
                    k === 0 && 'led',
                    won && 'took the trick',
                    `took ${v.tricks[seat]}, bid ${plainScore(v.bids[seat])}`,
                  ],
                },
              };
            }),
          },
        };
    const stats: MiniStat[] = [
      {
        mark: v.mode === 'chase' ? 'up' : 'down',
        label: v.mode === 'chase' ? 'Chase tricks' : 'Dodge tricks',
        a11y: { label: `Everyone must ${goal}`, thing: v.mode! },
      },
      {
        mark: MINI_SUITS[trump],
        label: 'Trump',
        a11y: {
          label: `${suitName(trump)} are trump`,
          about: [v.broken ? 'trump has been played' : 'no trump played yet'],
        },
      },
    ];
    if (!watching)
      stats.push({
        label: 'You',
        value: v.tricks[me],
        ...(v.bids[me] > 0 ? { of: v.bids[me] } : {}),
        a11y: `You took ${v.tricks[me]}, bid ${plainScore(v.bids[me])}`,
      });
    const done = v.history.length / v.seats;
    const call = v.mode === 'chase' ? 'Chase tricks' : 'Dodge tricks';
    return {
      ...score,
      prompt:
        !done && !trick.length
          ? `${call}! ${myTurn ? 'Lead a card' : `{${v.turn}} leads`}`
          : t.prompt,
      a11y: {
        label: `${handName}, trick ${done + 1} of 13. Everyone must ${goal}`,
        about: [
          hidden ? 'a trump lies face down' : (t.a11y as string | undefined),
          `${suitName(trump)} are trump`,
          !watching && `you took ${v.tricks[me]} and bid ${plainScore(v.bids[me])}`,
        ],
      },
      parts: [{ optional: true, a11y: 'This hand', stats }, row, ...hand],
      moves,
    };
  },
});

import {
  cardName,
  defineMini,
  MINI_SUITS,
  type MiniFace,
  type MiniPart,
  type MiniPiece,
  type MiniStat,
  type MiniTap,
  miniBid,
  miniRecap,
  miniTrick,
  openBids,
  type PlayingCard,
  type Suit,
  seatOrder,
  sortHand,
  suitName,
  suitSymbol,
  trickWinner,
} from 'zolvery';
import { bestSuit, estimate } from './bot';
import * as r from './rules';

const SUITS: Suit[] = ['S', 'H', 'C', 'D'];
const low = (c: PlayingCard) => cardName(c).toLowerCase();
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);
const worth = (c: PlayingCard) => (r.points(c) ? `worth ${r.points(c)} points` : 'worth no points');
const face = (card: PlayingCard): MiniFace => ({
  card,
  a11y: { value: r.power(card) + 1, about: [worth(card)] },
});

export default defineMini<r.View>({
  watch: false,
  scored: true,
  players: 5,
  accent: 'sky',
  settings: { hands: '2' },
  things: {
    call: {
      icon: 'choose',
      aliases: ['choose', 'name'],
      about: ['its suit becomes trump and its holder is your secret partner'],
    },
    partner: { icon: 'card', about: ['holds the called card and plays with the caller'] },
  },
  view(v, ctx) {
    const { me, myTurn, watching } = ctx;
    const { auction, caller, partner } = v;
    const order = seatOrder(5, (me + 1) % 5);
    const handName = `Hand ${v.hand} of ${v.length}`;
    const role = (i: number) => (i === caller ? 'Caller' : i === partner ? 'Partner' : '');
    const sides: MiniPiece[] = r.SEATS.map((seat) => ({
      seat,
      a11y: {
        about: [
          v.phase === 'bid' && !!auction.passed[seat] && 'passed',
          v.phase === 'bid' && !auction.passed[seat] && auction.made[seat] !== null
            ? `bid ${auction.made[seat]}`
            : false,
          seat === caller && `called with a bid of ${v.bid}`,
          seat === partner && 'partner of the caller',
          v.phase === 'play' && `took ${v.taken[seat]} card points`,
        ],
      },
    }));
    const score = { sides, scores: v.scores, unit: 'points' };
    const ally = !watching && caller !== null && r.allied(v, me);

    if (v.scored) {
      const s = v.scored;
      return {
        ...score,
        ...miniRecap(ctx, {
          prompt: watching
            ? s.made
              ? 'Bid made'
              : 'Bid stopped'
            : ally
              ? s.made
                ? 'You made the bid'
                : 'You fell short'
              : s.made
                ? 'They made the bid'
                : 'You stopped the bid',
          columns: ['Points'],
          rows: seatOrder(5, me).map((seat) => ({
            seat,
            values: [v.taken[seat]],
            change: s.change[seat],
            total: v.scores[seat],
            about: [role(seat).toLowerCase()],
          })),
          next: ['next'],
          nextLabel: `Deal hand ${v.hand + 1}`,
          about: [
            `the pair took ${s.took} of the ${v.bid} points they needed`,
            `{${partner}} was the partner`,
            !!ctx.result?.label?.includes('card points') &&
              'the tie went to whoever took the most card points',
          ],
        }),
      };
    }

    const cards = sortHand(v.cards, {
      power: r.power,
      suits: v.trump ? [v.trump, ...SUITS.filter((s) => s !== v.trump)] : SUITS,
    });
    const hand: MiniPart[] = watching
      ? []
      : [{ a11y: 'Your hand', hand: { cards: cards.map(face), most: 8 } }];

    if (v.phase === 'bid') {
      const strip: MiniPart = {
        optional: myTurn,
        a11y: 'Bids',
        roster: {
          look: 'strip',
          players: order.map((seat) => ({
            seat,
            tag: auction.passed[seat] ? 'Pass' : `${auction.made[seat] ?? '–'}`,
            on: seat === v.turn,
            a11y: auction.passed[seat]
              ? `{${seat}} passed`
              : auction.made[seat] !== null
                ? `{${seat}} bid ${auction.made[seat]}`
                : `{${seat}} has not bid`,
          })),
        },
      };
      const b = miniBid(ctx, {
        bids: openBids(auction),
        bid: (n) => ['bid', n],
        pass: ['pass'],
        prompt: auction.high ? `Beat ${auction.high} or pass` : 'Bid for points, or pass',
        near: cards.length ? Math.round(estimate(cards, bestSuit(cards))) : undefined,
        about: (n) => [
          `you and a partner must take ${n} of 120 points`,
          `win or lose ${2 * r.stake(n)}`,
        ],
      });
      return {
        ...score,
        prompt: myTurn ? b.prompt : `{${v.turn}} is bidding`,
        a11y: {
          label: `${handName}, bidding. ${auction.high ? `{${auction.leader}} bid ${auction.high}` : 'Nobody has bid yet'}`,
          about: ['the winner calls a card to pick trump and a secret partner'],
        },
        parts: [strip, ...b.parts, ...hand],
        moves: b.moves,
      };
    }

    if (v.phase === 'call') {
      const held = (s: Suit) => cards.filter((c) => c[1] === s).length;
      const moves: MiniTap[] = myTurn
        ? SUITS.flatMap((s) =>
            r.ORDER.map((_, n) => r.cardAt(9 - n, s))
              .filter((c) => !cards.includes(c))
              .map((c) => ({
                to: `suits:${s}`,
                move: ['call', c],
                label: `${c[0]}${suitSymbol(s)}`,
                ask: `Call which card in ${suitName(s)}?`,
                a11y: { label: `Call the ${low(c)}`, thing: 'call', about: [worth(c)] },
              })),
          )
        : [];
      const pick: MiniPart = myTurn
        ? {
            id: 'suits',
            a11y: 'Trump suit',
            choices: {
              cols: 2,
              items: SUITS.map((s) => ({
                id: s,
                label: capital(suitName(s)),
                mark: MINI_SUITS[s],
                a11y: `${capital(suitName(s))}, you hold ${held(s)}`,
              })),
            },
          }
        : {
            a11y: 'The bid',
            stats: [{ label: 'Bid', value: v.bid, of: r.TOTAL, a11y: `Bid of ${v.bid} points` }],
          };
      return {
        ...score,
        prompt: myTurn ? 'Call a card to pick your partner' : `{${caller}} is calling a card`,
        a11y: {
          label: `${handName}. {${caller}} won the bid at ${v.bid}`,
          about: ['the called card sets trump and its holder is the secret partner'],
        },
        parts: [pick, ...hand],
        moves,
      };
    }

    const called = v.called!;
    const rules = r.rulesFor(v.trump);
    const done = v.history.length / 5;
    const best = trickWinner(v.trick, rules);
    const pot = r.pointsIn(v.trick);
    const pair = v.taken[caller!] + (partner === null ? 0 : v.taken[partner]);
    const rest = v.taken.reduce((a, b) => a + b, 0) - pair;
    const stop = r.TOTAL - v.bid + 1;
    const goal = watching
      ? `the pair needs ${v.bid} points`
      : ally
        ? `you and your partner need ${v.bid} points`
        : `you and two others need ${stop} points to stop the bid`;
    const t = miniTrick(ctx, {
      hand: cards,
      trick: v.trick,
      play: (card) => ['play', card],
      rules,
      legal: cards,
      most: 8,
      last: v.lastTrick,
      about: (card) => [
        card === called && 'reveals you as the partner',
        r.points(card) > 0 && worth(card),
      ],
    });
    const stats: MiniStat[] = [
      {
        label: partner === null ? 'Caller' : ally ? 'Us' : 'Pair',
        value: pair,
        of: v.bid,
        a11y:
          partner === null
            ? `The caller took ${pair} and the pair needs ${v.bid}`
            : `The pair took ${pair} of ${v.bid}`,
      },
      partner === null
        ? { label: 'Others', value: rest, a11y: `The others took ${rest}` }
        : {
            label: watching || ally ? 'Rivals' : 'Us',
            value: rest,
            of: stop,
            a11y: `The other three took ${rest} of ${stop}`,
          },
      {
        mark: MINI_SUITS[v.trump!],
        label: 'Called',
        value: called[0],
        a11y: {
          label: `The ${low(called)} was called, ${suitName(v.trump!)} are trump`,
          about: [
            partner === null
              ? 'the partner is still hidden'
              : v.revealed
                ? `{${partner}} is the partner`
                : 'you are the secret partner',
          ],
        },
      },
    ];

    const past = !v.trick.length ? v.lastTrick : null;
    const shown = past ? past.plays : v.trick;
    const row: MiniPart = {
      a11y: t.parts[0].a11y,
      table: {
        look: 'row',
        most: 5,
        piles: order.map((seat) => {
          const k = shown.findIndex((p) => p.seat === seat);
          const card = k < 0 ? null : shown[k].card;
          const won = past?.winner === seat;
          return {
            seat,
            card: card ? face(card) : null,
            won,
            label: seat === caller ? 'Bid' : seat === partner ? 'Ally' : `${v.taken[seat]}`,
            a11y: {
              label: card ? `{${seat}} played the ${low(card)}` : `{${seat}} has yet to play`,
              about: [
                role(seat).toLowerCase(),
                k === 0 && 'led',
                won && 'took the trick',
                `has ${v.taken[seat]} points`,
              ],
            },
          };
        }),
      },
    };
    let prompt = t.prompt;
    if (myTurn && v.trick.length) prompt = pot ? `${pot} points at stake` : 'Play any card';
    else if (myTurn && !done) prompt = `Lead a card. Take ${v.bid} together`;
    else if (!done && !v.trick.length && !watching)
      prompt = me === partner ? "You're the secret partner" : `Stop the bid of ${v.bid}`;
    else if (past?.plays.some((p) => p.card === called) && partner !== me)
      prompt = `{${partner}} is the partner${myTurn ? '. Lead a card' : ''}`;

    return {
      ...score,
      prompt,
      a11y: {
        label: `${handName}, trick ${done + 1} of 8. ${capital(goal)}`,
        about: [
          t.a11y as string | undefined,
          `${suitName(v.trump!)} are trump`,
          partner === null
            ? `whoever holds the ${low(called)} is the caller's partner`
            : !v.revealed && 'you are the secret partner',
          pot > 0 && `${pot} points in this trick`,
          !!best &&
            r.allied(v, best.seat) &&
            !watching &&
            (ally ? 'your side leads' : 'the pair leads'),
        ],
      },
      parts: [{ optional: true, a11y: 'Card points', stats }, watching ? t.parts[0] : row, ...hand],
      moves: t.moves,
    };
  },
});

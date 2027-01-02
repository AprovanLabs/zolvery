import { defineMini, type MiniFace, type MiniMove, type MiniPart, type MiniPile } from 'zolvery';
import {
  BOUNTY,
  CALLS,
  CARDS,
  type Call,
  left,
  ROUNDS,
  type Round,
  scores,
  settle,
  sideOf,
  type View,
} from './rules';

const mark = (c: Call) => (c === 'high' ? 'up' : 'down');
const face = (n: number): MiniFace => ({
  label: `${n}`,
  mark: mark(sideOf(n)),
  tone: sideOf(n) === 'high' ? 'accent' : undefined,
  a11y: { thing: sideOf(n) },
});

function told(r: Round, hider: number) {
  const caller = 1 - hider;
  const o = settle(r, hider);
  return `{${hider}} hid ${r[hider].card}, {${caller}} called ${r[caller].call}: {${o.to}} +${o.points}`;
}

export default defineMini<View>({
  watch: 12,
  scored: true,
  accent: 'stone',
  things: {
    low: { about: ['low card'] },
    high: { about: ['high card'] },
    callLow: { icon: 'down', aliases: ['guess low', 'lower'] },
    callHigh: { icon: 'up', aliases: ['guess high', 'higher'] },
  },
  view(v, { me, myTurn, result, watching, room }) {
    const them = 1 - me;
    const n = v.rounds.length;
    const last: Round | undefined = v.rounds[n - 1];
    const hand = left(v.rounds, me);
    const theirs = left(v.rounds, them);
    const small = room === 'watch';
    const got = last ? scores([last]) : [0, 0];
    const news = !last
      ? ''
      : !got[them]
        ? `{${me}} took all ${got[me]}`
        : !got[me]
          ? `{${them}} took all ${got[them]}`
          : `{${me}} took ${got[me]}, {${them}} ${got[them]}`;

    const revealed = (s: number): MiniPile => {
      const o = settle(last, 1 - s);
      const mineGot = got[s];
      return {
        seat: s,
        card: face(last[s].card),
        label: `${last[s].call} · ${mineGot ? `+${mineGot}` : '0'}`,
        won: mineGot > got[1 - s],
        a11y: {
          label: `{${s}} hid ${last[s].card} and called ${last[s].call}`,
          about: [o.caught ? 'called right' : 'missed', `scored ${mineGot}`],
        },
      };
    };

    if (result && small && last)
      return {
        a11y: { label: news, about: [told(last, them), told(last, me)] },
        parts: [
          {
            a11y: `Round ${n} result`,
            table: { look: 'row', piles: [revealed(them), revealed(me)] },
          },
        ],
      };
    if (result) {
      return {
        a11y: last ? { label: news, about: [told(last, them), told(last, me)] } : undefined,
        parts: n
          ? [
              {
                a11y: 'Cards played each round',
                table: {
                  look: 'rows',
                  piles: [them, me].map((s) => ({
                    seat: s,
                    value: scores(v.rounds)[s],
                    cards: v.rounds.map((r) => ({
                      ...face(r[s].card),
                      sub: `+${scores([r])[s]}`,
                      a11y: `${r[s].card}, called ${r[s].call}, scored ${scores([r])[s]}`,
                    })),
                    a11y: `{${s}'s} cards`,
                  })),
                },
              },
            ]
          : [],
      };
    }

    const showing = !!last && !v.mine;
    const piles: MiniPile[] = showing
      ? [revealed(them), revealed(me)]
      : [them, me].map((s) =>
          s === me && v.mine
            ? {
                seat: s,
                card: face(v.mine.card),
                label: `called ${v.mine.call}`,
                a11y: `You hid ${v.mine.card} and called ${v.mine.call}`,
              }
            : {
                seat: s,
                card: v.ready[s] ? { back: true } : null,
                label: v.ready[s] ? 'ready' : 'choosing',
                a11y: v.ready[s] ? `{${s}} chose` : `{${s}} {${s}:are|is} choosing`,
              },
        );
    const parts: MiniPart[] = [];
    if (!small || !myTurn)
      parts.push({
        a11y: showing ? `Round ${n} result` : `Round ${n + 1}`,
        table: { look: 'row', piles },
      });

    const on = (c: Call) => CARDS.filter((x) => sideOf(x) === c && theirs.includes(x));
    const moves: MiniMove[] = [];
    if (!watching) {
      const shown = v.mine ? hand.filter((c) => c !== v.mine!.card) : hand;
      parts.push({
        a11y: 'Your cards',
        hand: { cards: shown.map(face), most: 8, look: 'tiles' },
      });
      if (!small)
        parts.push({
          a11y: 'Call their card',
          choices: {
            cols: 2,
            items: CALLS.map((c) => ({
              id: c === 'low' ? 'callLow' : 'callHigh',
              label: `Call ${c}`,
              mark: mark(c),
              sub: on(c).length ? `They have ${on(c).join(' ')}` : 'None left',
              on: v.mine?.call === c,
            })),
          },
        });
      if (myTurn)
        shown.forEach((card, i) => {
          for (const call of CALLS) {
            const rest = on(call);
            moves.push({
              ...(small
                ? { to: `hand:${i}`, label: `Call ${call}`, mark: mark(call) }
                : {
                    from: `hand:${i}`,
                    to: call === 'low' ? 'choices:callLow' : 'choices:callHigh',
                    ask: `Hiding ${card}. Is theirs low or high?`,
                  }),
              move: ['pick', { card, call }],
              a11y: {
                label: `Hide ${card} and call ${call}`,
                thing: call === 'low' ? 'callLow' : 'callHigh',
                about: [
                  `you score ${BOUNTY} if theirs is ${call}`,
                  `you score ${card} if they miss your ${sideOf(card)} card`,
                  rest.length
                    ? `they have ${rest.join(', ')} left`
                    : `they have no ${call} cards left`,
                ],
              },
            });
          }
        });
    }
    return {
      private: v.mine ? true : undefined,
      prompt: myTurn
        ? last
          ? small
            ? news
            : `${news}. Pick a card`
          : small
            ? 'Pick a card to hide'
            : 'Round 1 of 6. Pick a card to hide'
        : v.mine
          ? `You called ${v.mine.call}`
          : news,
      a11y: {
        label: `Round ${n + 1} of ${ROUNDS}`,
        about: [
          last && told(last, them),
          last && told(last, me),
          !watching && `{${them}} {${them}:have|has} ${theirs.join(', ')} left`,
          myTurn && v.ready[them] && `{${them}} already chose`,
        ],
      },
      parts,
      moves,
    };
  },
});

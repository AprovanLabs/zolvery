import {
  defineMini,
  type MiniPart,
  type MiniStat,
  type MiniTap,
  miniButton,
  miniGrid,
  miniTrick,
  type PlayingCard,
  sortHand,
  trickWinner,
} from 'zolvery';
import { estimate } from './bot';
import * as r from './rules';

// Written out here because importing `cardName` would change the compiled rules.
const RANKS = 'two three four five six seven eight nine ten jack queen king ace'.split(' ');
const SUITS: Record<string, string> = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' };
const low = (c: PlayingCard) => `${RANKS['23456789TJQKA'.indexOf(c[0])]} of ${SUITS[c[1]]}`;
const tricks = (n: number) => `${n} trick${n === 1 ? '' : 's'}`;
const bags = (n: number) => `${n} bag${n === 1 ? '' : 's'}`;
const signed = (n: number) => (n > 0 ? `+${n}` : r.plain(n));
const bidText = (n: number) => (n ? String(n) : 'Nil');
const bidSaid = (n: number) => (n ? String(n) : 'nil');
const BIDS = Array.from({ length: 14 }, (_, i) => i);

export default defineMini<r.View>({
  watch: false,
  scored: true,
  accent: 'sky',
  settings: { target: '0' },
  things: {
    bid: { icon: 'bid' },
    nil: {
      icon: 'bid',
      aliases: ['bid zero', 'bid 0', 'go nil', 'nothing'],
      about: ['win 100 for taking no tricks, or lose 100'],
    },
  },
  view(v, ctx) {
    const { me, myTurn, result, watching, room } = ctx;
    const us = r.teamOf(me);
    const them = 1 - us;
    const mate = r.partnerOf(me);
    const small = room === 'watch';
    const side = (t: number) =>
      watching ? `{${t}'s} team` : t === us ? 'your team' : 'the other team';
    const sideName = (t: number) => (watching ? '' : t === us ? 'Us' : 'Them');
    const goal = v.target
      ? `game to ${v.target}, at most ${r.maxHands(v.target)} hands`
      : 'a single hand';
    const partner = !watching && `{${mate}} is your partner`;
    const order = [1, 2, 3, 0].map((k) => (me + k) % 4);
    const sides = r.SEATS.map((seat) => ({
      seat,
      a11y: {
        about: [
          !watching && seat === mate && 'your partner',
          !watching && r.teamOf(seat) !== us && 'opponent',
          v.bids[seat] !== null && `bid ${bidSaid(v.bids[seat]!)}`,
          v.phase === 'play' && `took ${tricks(v.tricks[seat])}`,
        ],
      },
    }));
    const single = !v.target && !v.scored;
    const score = {
      sides,
      scores: single ? v.tricks : r.SEATS.map((i) => v.scores[r.teamOf(i)]),
      unit: single ? 'tricks' : 'points',
    };

    if (v.scored) {
      const s = v.scored;
      const mine = s.sides[us];
      const next = `Deal hand ${v.hand + 1}`;
      const go = miniButton(small ? 'Next hand' : next, ['next'], 'next', {
        label: next,
        icon: 'yes',
      });
      const rows: [string, (x: r.Side, t: number) => string][] = [
        ['Bid', (x) => `${x.bid}`],
        ['Tricks', (x) => `${x.took}`],
        ['Contract', (x) => signed(x.contract)],
      ];
      if (s.bids.includes(0)) rows.push(['Nil', (x) => signed(x.nil)]);
      if (s.sides.some((x) => x.penalty)) rows.push(['10 bags', (x) => signed(-x.penalty)]);
      rows.push(['This hand', (x) => signed(x.total)]);
      if (v.target) rows.push(['Score', (_, t) => r.plain(v.scores[t])]);
      const told = (t: number) => {
        const x = s.sides[t];
        return `${side(t)} bid ${x.bid}, took ${x.took}, ${signed(x.total)} points`;
      };
      const sheet: MiniPart = small
        ? {
            a11y: 'This hand',
            stats: (watching ? [] : [us, them]).map((t) => ({
              label: sideName(t),
              value: signed(s.sides[t].total),
              a11y: told(t),
            })),
          }
        : {
            a11y: 'Score for this hand',
            ...miniGrid(
              rows.length,
              2,
              (_, k, c) => {
                const t = c ? them : us;
                const [label, f] = rows[k];
                const x = s.sides[t];
                return {
                  text: f(x, t),
                  tint:
                    label === 'This hand'
                      ? x.total > 0
                        ? 'good'
                        : x.total < 0
                          ? 'bad'
                          : undefined
                      : undefined,
                  a11y: `${side(t)}, ${label.toLowerCase()} ${f(x, t)}`,
                };
              },
              {
                look: 'tiles',
                wide: 2.6,
                clues: {
                  left: rows.map((x) => x[0]),
                  top: watching ? ['Team 1', 'Team 2'] : ['Us', 'Them'],
                },
              },
            ),
          };
      const parts: MiniPart[] = [];
      if (!(small && watching)) parts.push(sheet);
      else
        parts.push({
          a11y: 'Last trick',
          table: { trick: v.lastTrick!.plays, winner: v.lastTrick!.winner },
        });
      if (myTurn && !result) parts.push(go.part);
      return {
        ...score,
        prompt:
          watching || !mine.bid
            ? 'Hand over'
            : mine.took >= mine.bid
              ? 'Your team made its bid'
              : 'Your team fell short',
        a11y: {
          label: `Hand ${v.hand} over: ${told(us)}; ${told(them)}`,
          about: [
            ...r.SEATS.filter((i) => s.bids[i] === 0).map(
              (i) => `{${i}} ${s.tricks[i] ? 'failed' : 'made'} nil`,
            ),
            goal,
          ].slice(0, 5),
        },
        parts,
        moves: go.moves,
      };
    }

    const cards = sortHand(v.cards);
    const hand: MiniPart[] = watching ? [] : [{ a11y: 'Your hand', hand: { cards, most: 13 } }];
    const bagFacts = [us, them].map((t) => v.bags[t] > 0 && `${side(t)} has ${bags(v.bags[t])}`);

    if (v.phase === 'bid') {
      const mateBid = v.bids[mate];
      const made = r.SEATS.filter((i) => v.bids[i] !== null);
      const strip: MiniPart = {
        optional: myTurn,
        a11y: 'Bids',
        roster: {
          look: 'strip',
          players: order.map((seat) => {
            const b = v.bids[seat];
            return {
              seat,
              tag: b === null ? '–' : bidText(b),
              on: seat === v.turn,
              a11y: {
                label: b === null ? `{${seat}} has not bid` : `{${seat}} bid ${bidSaid(b)}`,
                value: b ?? undefined,
                about: [!watching && seat === mate && 'your partner'],
              },
            };
          }),
        },
      };
      const bidMove = (n: number, to: string, label?: string): MiniTap => ({
        to,
        label,
        move: ['bid', n],
        a11y: n
          ? {
              label: `Bid ${n}`,
              thing: 'bid',
              value: n,
              about: [
                !!mateBid && `your team will need ${tricks(n + mateBid)}`,
                `worth ${n * 10} points if your team makes its bid`,
              ],
            }
          : { label: 'Bid nil', thing: 'nil', value: 0 },
      });
      const parts: MiniPart[] = [strip];
      let moves: MiniTap[] = [];
      if (myTurn && small) {
        // The watch shows a few bids near what the hand is worth and lists the rest.
        const guess = Math.max(1, Math.min(12, Math.round(estimate(cards))));
        const near = [guess - 1, guess, guess + 1].filter((n) => n > 0);
        const rest = BIDS.filter((n) => !near.includes(n));
        parts.push({
          a11y: 'Your bid',
          choices: {
            cols: near.length + 1,
            items: [
              ...near.map((n) => ({ id: `b${n}`, label: `${n}` })),
              { id: 'more', label: '…', a11y: 'Other bids' },
            ],
          },
        });
        moves = [
          ...near.map((n) => bidMove(n, `choices:b${n}`)),
          ...rest.map((n) => ({ ...bidMove(n, 'choices:more', bidText(n)), ask: 'Your bid' })),
        ];
      } else if (myTurn) {
        parts.push({
          a11y: 'Your bid',
          ...miniGrid(2, 7, (n) => ({ text: bidText(n), a11y: n ? `Bid ${n}` : 'Bid nil' }), {
            look: 'tiles',
            wide: 1.2,
          }),
        });
        moves = BIDS.map((n) => bidMove(n, `grid:${n}`));
      }
      parts.push(...hand);
      return {
        ...score,
        prompt: !myTurn
          ? `{${v.turn}} is bidding`
          : mateBid !== null
            ? `Partner bid ${bidText(mateBid)}. Your bid?`
            : small
              ? 'Your bid?'
              : 'How many tricks will you take?',
        a11y: {
          label: `Hand ${v.hand}, bidding. ${
            made.length
              ? made.map((i) => `{${i}} bid ${bidSaid(v.bids[i]!)}`).join(', ')
              : 'Nobody has bid yet'
          }`,
          about: [partner, 'spades are trump', ...bagFacts, goal],
        },
        parts,
        moves,
      };
    }

    const done = Math.floor(v.history.length / 4);
    const c = [r.contract(v.bids, v.tricks, 0), r.contract(v.bids, v.tricks, 1)];
    const best = trickWinner(v.trick, r.RULES);
    const tally = (t: number) => `${side(t)} ${c[t].took} of ${c[t].bid}`;
    const nils = r.SEATS.filter((i) => v.bids[i] === 0);
    const t = miniTrick(ctx, {
      hand: cards,
      trick: v.trick,
      play: (card) => ['play', card],
      rules: r.RULES,
      legal: r.legal(cards, v.trick, v.broken),
      most: 13,
      last: v.lastTrick,
      about: (card, wins) => {
        const closes = v.trick.length === 3;
        const mine = c[us];
        return [
          v.bids[me] === 0 &&
            !v.tricks[me] &&
            wins &&
            (closes ? 'breaks your nil' : 'risks your nil'),
          !!best &&
            best.seat === mate &&
            (wins
              ? v.bids[mate] === 0 && !v.tricks[mate]
                ? "saves your partner's nil"
                : 'beats your partner'
              : 'your partner is winning'),
          !!best &&
            best.seat !== mate &&
            v.bids[best.seat] === 0 &&
            !v.tricks[best.seat] &&
            (wins ? 'lets their nil bidder off' : 'leaves their nil bidder winning'),
          closes && wins && !!v.bids[me] && mine.took + 1 === mine.bid && 'makes your bid',
          closes && wins && !!v.bids[me] && mine.took >= mine.bid && 'an extra trick, a bag',
          card[1] === 'S' && !v.broken && 'breaks spades',
        ]
          .filter(Boolean)
          .slice(0, 2);
      },
    });
    const stats: MiniStat[] = [us, them].map((k) => ({
      label: watching ? (k === us ? 'Team 1' : 'Team 2') : sideName(k),
      value: c[k].took,
      of: c[k].bid,
      a11y: {
        label: `${side(k)} took ${c[k].took} of ${tricks(c[k].bid)} bid`,
        about: [v.bags[k] > 0 && bags(v.bags[k])],
      },
    }));
    stats.push({
      mark: 'spade',
      label: v.broken ? 'Broken' : 'Not broken',
      a11y: v.broken ? 'Spades are broken' : 'Spades are not broken',
    });

    const past = !v.trick.length ? v.lastTrick : null;
    const shown = past ? past.plays : v.trick;
    // A trick laid out in a cross leaves no room for two rows of cards.
    const row: MiniPart = {
      a11y: t.parts[0].a11y,
      table: {
        look: 'row',
        most: 4,
        piles: order.map((seat) => {
          const k = shown.findIndex((p) => p.seat === seat);
          const card = k < 0 ? null : shown[k].card;
          const won = past?.winner === seat;
          return {
            seat,
            card,
            won,
            label: `${v.tricks[seat]}/${bidText(v.bids[seat]!)}`,
            a11y: {
              label: card ? `{${seat}} played the ${low(card)}` : `{${seat}} has yet to play`,
              about: [
                seat === mate && 'your partner',
                k === 0 && 'led',
                won && 'took the trick',
                `took ${v.tricks[seat]}, bid ${bidSaid(v.bids[seat]!)}`,
              ],
            },
          };
        }),
      },
    };
    return {
      ...t,
      ...score,
      prompt:
        small && myTurn
          ? `${t.prompt} · Us ${c[us].took}/${c[us].bid}`
          : myTurn && !v.trick.length
            ? past
              ? `{${past.winner}} took it. Your lead`
              : 'Your lead'
            : t.prompt,
      a11y: {
        label: `Hand ${v.hand}, trick ${done + 1} of 13. Tricks: ${tally(us)}, ${tally(them)}`,
        about: [
          (t.a11y as string | undefined) ?? false,
          !watching &&
            `you took ${v.tricks[me]} of ${bidSaid(v.bids[me]!)}, partner {${mate}} ${v.tricks[mate]} of ${bidSaid(v.bids[mate]!)}`,
          nils.length > 0 &&
            nils.map((i) => `{${i}} bid nil${v.tricks[i] ? ' and failed' : ''}`).join(', '),
          v.broken ? 'spades are broken' : 'spades are not broken',
          bagFacts.filter(Boolean).join(', '),
        ],
      },
      parts: [
        { optional: true, a11y: 'Tricks taken of tricks bid', stats },
        small || watching ? t.parts[0] : row,
        ...hand,
      ],
    };
  },
});

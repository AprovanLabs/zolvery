import {
  defineMini,
  MINI_SUITS,
  type MiniChoice,
  type MiniFace,
  type MiniMove,
  type MiniPart,
  type MiniStat,
  type MiniTable,
  miniTrick,
  type PlayingCard,
  type Suit,
  sortHand,
  suitName,
} from 'zolvery';
import { HAND, MAX_HANDS, nextSeat, RULES, SEATS, trumpsIn, type View } from './table';

const ORDER: Suit[] = ['S', 'H', 'C', 'D'];
const title = (s: Suit) => suitName(s)[0].toUpperCase() + suitName(s).slice(1);
const tricks = (n: number) => `${n} trick${n === 1 ? '' : 's'}`;
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
const points = (n: number) => `${n} point${n === 1 ? '' : 's'}`;

export default defineMini<View>({
  watch: false,
  scored: true,
  accent: 'leaf',
  things: {
    right: { about: ['right bower, the highest card'], aliases: ['right bower', 'bower'] },
    left: { about: ['left bower, counts as trump'], aliases: ['left bower', 'bower'] },
    widow: {
      icon: 'swap',
      aliases: ['take the widow', 'swap hands', 'kitty', 'blind'],
      about: ['trades your whole hand for five hidden cards'],
    },
    trump: { icon: 'choose' },
  },
  view(v, ctx) {
    const { me, myTurn, watching } = ctx;
    const small = ctx.room === 'watch';
    const order = Array.from({ length: SEATS }, (_, k) => (me + k) % SEATS);
    const last = v.last;
    const recap = last
      ? `{${last.bidder}} bid ${last.bid} and ${
          last.tricks[last.bidder] >= last.bid ? 'made it' : `took ${last.tricks[last.bidder]}`
        }`
      : '';
    const strip = (
      a11y: string,
      tag: (s: number) => string,
      said: (s: number) => string,
      full = false,
    ): MiniPart => ({
      optional: !full,
      a11y,
      roster: {
        look: full ? undefined : 'strip',
        players: order.map((seat) => ({
          seat,
          tag: tag(seat),
          on: !ctx.result && v.turn === seat,
          a11y: `{${seat}}: ${said(seat)}`,
        })),
      },
    });
    const changed = (s: number) => `${tricks(last!.tricks[s])}, score ${signed(last!.change[s])}`;

    if (v.phase === 'over' || (ctx.result && v.phase !== 'play'))
      return {
        prompt: recap || undefined,
        a11y: 'Lowest score wins',
        parts: !last
          ? []
          : small
            ? [
                {
                  a11y: 'Last hand',
                  stats: [
                    {
                      label: 'Last hand',
                      value: signed(last.change[me]),
                      a11y: `Last hand, ${changed(me)}`,
                    },
                  ],
                },
              ]
            : [
                strip(
                  'Last hand',
                  (s) => `${signed(last.change[s])} · ${last.tricks[s]} won`,
                  changed,
                  true,
                ),
              ],
      };

    const rules = v.trump ? RULES[v.trump] : {};
    const cards = sortHand(v.cards, {
      ...rules,
      suits: v.trump ? [v.trump, ...ORDER.filter((s) => s !== v.trump)] : ORDER,
    });
    const hand: MiniPart[] = watching ? [] : [{ a11y: 'Your hand', hand: { cards, most: HAND } }];

    if (v.phase !== 'play') {
      const bids = strip(
        'Bids',
        (s) => (v.bids[s] === null ? '–' : v.bids[s] ? `${v.bids[s]}` : 'Pass'),
        (s) => (v.bids[s] === null ? 'no bid yet' : v.bids[s] ? `bid ${v.bids[s]}` : 'passed'),
        watching && !small,
      );
      const high = v.bidder === null ? 'No bids yet' : `{${v.bidder}} bid ${tricks(v.bid)}`;
      const a11y = {
        label: `Hand ${v.hand}. ${high}. Lowest score wins`,
        about: [
          last && v.phase === 'bid' && `last hand, ${recap}`,
          v.swapped && `{${v.bidder}} took the widow`,
        ],
      };
      const moves: MiniMove[] = [];
      const parts: MiniPart[] = [bids];
      const items: MiniChoice[] = [];
      const extra: MiniChoice[] = [];
      const open = [1, 2, 3, 4, 5].filter((n) => n > v.bid);
      const joined = small || (v.phase === 'bid' && open.length <= 2);
      const side = joined ? 'choices' : 'side';
      let prompt = '';
      let cols = 2;
      if (v.phase === 'bid') {
        if (last && !watching)
          parts.push({
            optional: true,
            a11y: 'Last hand',
            stats: [
              {
                label: 'Last hand',
                value: signed(last.change[me]),
                a11y: { label: `Last hand, ${changed(me)}`, about: [recap] },
              },
              { label: 'Hand', value: v.hand, a11y: `Hand ${v.hand} of at most ${MAX_HANDS}` },
            ],
          });
        if (myTurn) {
          const forced = v.bidder === null && nextSeat(me) === v.first;
          prompt = v.bid ? `Bid more than ${v.bid}, or pass` : 'How many tricks will you take?';
          cols = small ? 3 : open.length + (joined ? 1 : 0);
          for (const n of open) {
            items.push({ id: `b${n}`, label: open.length > 3 || small ? `${n}` : `Bid ${n}` });
            moves.push({
              to: `choices:b${n}`,
              move: ['bid', n],
              a11y: {
                label: `Bid ${tricks(n)}`,
                value: n,
                about: [
                  `takes ${points(n)} off your score if made, adds ${n} if missed`,
                  n === HAND && 'ends the bidding',
                ],
              },
            });
          }
          extra.push({ id: 'pass', label: 'Pass' });
          moves.push({
            to: `${side}:pass`,
            move: ['pass'],
            a11y: {
              label: 'Pass',
              about: [
                forced
                  ? `{${v.first}} must then take a bid of 1`
                  : 'each trick takes 1 off your score, none adds 1',
              ],
            },
          });
        } else prompt = v.bidder === null ? (last ? `Last hand: ${recap}` : 'No bids yet') : high;
      } else if (myTurn) {
        prompt = v.swapped
          ? 'New hand. Name trump'
          : v.forced
            ? 'All passed, so you bid 1. Name trump'
            : `You bid ${v.bid}. Name trump`;
        for (const s of ORDER) {
          const n = trumpsIn(cards, s);
          items.push({
            id: `t${s}`,
            label: small ? `${n}` : title(s),
            mark: MINI_SUITS[s],
            value: small ? undefined : n,
            a11y: `${title(s)}, ${n} trump`,
          });
          moves.push({
            to: `choices:t${s}`,
            move: ['trump', s],
            a11y: {
              label: `Name ${suitName(s)} trump`,
              thing: 'trump',
              value: n,
              about: [`gives you ${n} trump`, 'you lead the first trick'],
            },
          });
        }
        if (!v.swapped) {
          extra.push({ id: 'widow', label: small ? 'Widow' : 'Swap for the widow' });
          moves.push({
            to: `${side}:widow`,
            move: ['swap'],
            a11y: 'Swap your hand for the widow',
          });
        }
      } else prompt = `{${v.turn}} bid ${v.bid} and {${v.turn}:are|is} naming trump`;
      if (items.length)
        parts.push({
          a11y: v.phase === 'bid' ? 'Bid' : 'Trump',
          choices: { cols, items: joined ? [...items, ...extra] : items },
        });
      if (extra.length && !joined)
        parts.push({ id: 'side', a11y: 'Other actions', choices: { items: extra } });
      return { prompt, a11y, parts: [...parts, ...hand], moves };
    }

    const trump = v.trump!;
    const bidder = v.bidder!;
    const power = RULES[trump].power;
    const bower = (c: PlayingCard) =>
      power(c) === 16 ? 'right' : power(c) === 15 ? 'left' : undefined;
    const t = miniTrick(ctx, {
      hand: cards,
      trick: v.trick,
      play: (c) => ['play', c],
      rules: RULES[trump],
      most: HAND,
      last: v.lastTrick,
      center: small
        ? { label: 'Trump', mark: MINI_SUITS[trump], a11y: `${title(trump)} are trump` }
        : undefined,
      about: (c, wins) => [
        bower(c) === 'right' ? 'right bower' : bower(c) === 'left' && 'left bower',
        wins &&
          (me === bidder
            ? v.tricks[me] + 1 === v.bid && 'makes your bid'
            : v.tricks[me] === 0 && 'your first trick'),
      ],
    });
    const face = (card: PlayingCard, marked = false): MiniFace => {
      const b = bower(card);
      return {
        card,
        sub: marked && b ? 'Bower' : undefined,
        a11y: { value: power(card), thing: b },
      };
    };
    const table = (t.parts[0] as { table: MiniTable }).table;
    const shown = v.trick.length ? v.trick : (v.lastTrick?.plays ?? []);
    const need = v.bid - v.tricks[bidder];
    const facts: MiniStat[] = [
      {
        label: `${title(trump)} trump`,
        mark: MINI_SUITS[trump],
        tone: trump === 'H' || trump === 'D' ? 'bad' : undefined,
        a11y: `${title(trump)} are trump`,
      },
      {
        label: bidder === me && !watching ? 'Your bid' : 'Bid',
        value: v.tricks[bidder],
        of: v.bid,
        a11y: `{${bidder}} took ${v.tricks[bidder]} of ${v.bid} bid`,
      },
      ...(bidder !== me && !watching
        ? [{ label: 'You', value: v.tricks[me], a11y: `You have ${tricks(v.tricks[me])}` }]
        : []),
    ];
    return {
      ...t,
      prompt: ctx.result ? undefined : t.prompt,
      a11y: {
        label: `${title(trump)} are trump. {${bidder}} bid ${v.bid} and took ${v.tricks[bidder]}`,
        about: [
          t.a11y as string | undefined,
          need > 0 && `{${bidder}} {${bidder}:need|needs} ${need} more`,
          `tricks taken: ${order
            .filter((s) => s !== bidder)
            .map((s) => `{${s}} ${v.tricks[s]}`)
            .join(', ')}`,
        ],
      },
      parts: [
        ...(small ? [] : [{ a11y: 'Contract', stats: facts }]),
        ...(watching
          ? [
              strip(
                'Tricks taken',
                (s) => `${v.tricks[s]}`,
                (s) => tricks(v.tricks[s]),
              ),
            ]
          : []),
        {
          ...t.parts[0],
          table: { ...table, trick: shown.map((p) => ({ seat: p.seat, card: face(p.card) })) },
        },
        ...(watching
          ? []
          : [{ a11y: 'Your hand', hand: { cards: cards.map((c) => face(c, true)), most: HAND } }]),
      ],
    };
  },
});

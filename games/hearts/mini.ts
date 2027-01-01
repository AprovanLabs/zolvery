import {
  cardName,
  defineMini,
  type MiniA11y,
  type MiniFace,
  type MiniPart,
  type MiniSet,
  type MiniTap,
  miniButton,
  miniTrick,
  type PlayingCard,
  rankValue,
  type Suit,
  suitName,
  suitOf,
  trickWinner,
} from 'zolvery';
import {
  directionOf,
  giver,
  HAND,
  legal,
  MOON,
  PASS,
  pointsIn,
  pointsOf,
  QUEEN,
  receiver,
  SEATS,
  sorted,
  type View,
  winnerOf,
} from './rules';

const WAYS = ['', 'left', 'across', 'right'];
const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const low = (c: PlayingCard) => cardName(c).toLowerCase();
const and = (l: string[]) => `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`;
const fit = (t: string, other: string) => (t.length <= 80 ? t : other);

function suggestions(cards: PlayingCard[]): MiniSet[] {
  const high = cards.slice().sort((a, b) => rankValue(b) - rankValue(a));
  const out: MiniSet[] = [];
  const seen = new Set<string>();
  const add = (set: PlayingCard[], label: string, what: string) => {
    const s = sorted(set);
    const key = s.join();
    if (s.length !== PASS || seen.has(key)) return;
    seen.add(key);
    const names = and(s.map(low));
    out.push({
      set: s.map((c) => `hand:${cards.indexOf(c)}`),
      a11y: {
        label: fit(label || `Pass the ${names}`, `Pass ${what}`),
        about: label ? [names, what.startsWith('leaves') && what] : [what],
      },
    });
  };
  add(high.slice(0, 3), 'Pass your three highest cards', 'your three highest cards');
  add(high.slice(-3), 'Pass your three lowest cards', 'your three lowest cards');
  if (cards.includes(QUEEN))
    add(
      [QUEEN, ...high.filter((c) => c !== QUEEN).slice(0, 2)],
      'Pass the queen of spades and two highest',
      'the queen of spades and your two highest other cards',
    );
  const suits: Suit[] = ['S', 'H', 'C', 'D'];
  const of = (s: Suit) => high.filter((c) => suitOf(c) === s);
  for (const s of suits) {
    const held = of(s);
    if (held.length >= 3)
      add(
        held.slice(0, 3),
        `Pass your three highest ${suitName(s)}`,
        held.length === 3
          ? `leaves you with no ${suitName(s)}`
          : `leaves you ${held.length - 3} ${suitName(s)}`,
      );
    else if (held.length)
      add(
        [...held, ...high.filter((c) => suitOf(c) !== s).slice(0, 3 - held.length)],
        `Pass all your ${suitName(s)} and your highest`,
        `leaves you with no ${suitName(s)}`,
      );
  }
  const brief = suits.filter((s) => of(s).length && of(s).length < 3);
  for (const a of brief)
    for (const b of brief)
      if (a < b && of(a).length + of(b).length === 3)
        add([...of(a), ...of(b)], '', `leaves you with no ${suitName(a)} or ${suitName(b)}`);
  const danger = high.filter((c) => c === 'AS' || c === 'KS' || c === QUEEN);
  if (danger.length === 3) add(danger, '', 'your ace, king and queen of spades');
  return out;
}

export default defineMini<View>({
  watch: false,
  scored: true,
  accent: 'sky',
  settings: { length: 'single' },
  things: {
    queen: {
      about: ['worth 13 points'],
      aliases: ['black lady', 'black maria', 'the lady'],
    },
    heart: { about: ['worth 1 point'] },
    passing: { icon: 'swap', aliases: ['give', 'pass cards', 'hand over'] },
  },
  view(v, ctx) {
    const { me, myTurn, result, watching, room } = ctx;
    const small = room === 'watch';
    const goal = v.target ? `game ends at ${v.target}, lowest wins` : 'one hand, lowest wins';
    const order = [me, ...SEATS.map((k) => (me + k) % 4).slice(1)];

    if (v.phase === 'scored' || (result && v.history.length)) {
      const last = v.history[v.history.length - 1];
      const moon = last.moon === null ? '' : `{${last.moon}} shot the moon!`;
      const next = `Deal hand ${v.hand + 2}`;
      const go = miniButton(small ? 'Next hand' : next, ['next'], 'next', {
        label: next,
        icon: 'yes',
        about: [goal],
      });
      return {
        prompt: moon || (result ? 'Lowest score wins' : `Hand ${v.hand + 1} scored`),
        a11y: {
          label: `${moon ? `${moon} ` : ''}Hand ${v.history.length}: ${order.map((s) => `{${s}} +${last.points[s]}`).join(', ')}`,
          about: [goal],
        },
        parts: [
          small
            ? {
                a11y: 'Points this hand',
                stats: [
                  {
                    label: watching ? 'Lowest' : 'This hand',
                    value: watching ? Math.min(...v.scores) : `+${last.points[me]}`,
                    a11y: watching
                      ? `Lowest score ${Math.min(...v.scores)}`
                      : `You took ${pts(last.points[me])} this hand`,
                  },
                  ...(v.target && !watching ? [{ label: 'Total', value: v.scores[me] }] : []),
                ],
              }
            : {
                a11y: 'Points this hand',
                roster: {
                  players: order.map((seat) => ({
                    seat,
                    tag: v.target
                      ? `+${last.points[seat]} · ${v.scores[seat]}`
                      : `${last.points[seat]}`,
                    on: result ? result.winners.includes(seat) : last.points[seat] === 0,
                    a11y: {
                      label: `{${seat}}, ${pts(last.points[seat])} this hand`,
                      value: v.scores[seat],
                      about: [!!v.target && `${v.scores[seat]} in total`],
                    },
                  })),
                },
              },
          ...(myTurn && !result ? [go.part] : []),
        ],
        moves: go.moves,
      };
    }

    const thing = (c: PlayingCard) =>
      c === QUEEN ? 'queen' : suitOf(c) === 'H' ? 'heart' : undefined;
    const got = !v.done.length && v.got ? v.got : null;
    const face = (card: PlayingCard): MiniFace => ({
      card,
      tone: got?.includes(card) ? 'accent' : undefined,
      a11y: { thing: thing(card), about: [!!got?.includes(card) && 'just received'] },
    });
    const hand: MiniPart[] = watching
      ? []
      : [{ a11y: 'Your hand', hand: { cards: v.cards.map(face), most: HAND } }];

    if (v.phase === 'pass') {
      const way = WAYS[directionOf(v.hand)];
      const to = receiver(me, v.hand);
      const parts: MiniPart[] = [];
      if (v.gave)
        parts.push({
          a11y: 'Cards you passed',
          table: {
            look: 'row',
            piles: [{ cards: v.gave, seat: to, label: `Passed ${way}`, a11y: `Passed to {${to}}` }],
          },
        });
      else if (!small || watching)
        parts.push({
          optional: !watching,
          a11y: 'Players',
          roster: {
            look: 'strip',
            players: (watching ? order : order.slice(1)).map((seat) => ({
              seat,
              tag: v.passed[seat] ? 'Ready' : '…',
              on: !watching && seat === to,
              a11y: {
                label: `{${seat}}, ${v.passed[seat] ? 'has passed' : 'choosing cards'}`,
                about: [!watching && seat === to && 'gets your cards'],
              },
            })),
          },
        });
      parts.push(...hand);
      return {
        prompt: watching
          ? 'Players are passing cards'
          : myTurn
            ? small
              ? `Pass 3 ${way}`
              : `Choose three cards to pass ${way}`
            : 'Waiting for the others',
        a11y: {
          label: watching
            ? `Hand ${v.hand + 1}. Players pass three cards ${way}`
            : `Hand ${v.hand + 1}. You pass three cards ${way} to {${to}}`,
          about: [!watching && `you get three from {${giver(me, v.hand)}}`, goal],
        },
        parts,
        moves: [
          {
            pick: {
              from: v.cards.map((_, i) => `hand:${i}`),
              values: v.cards,
              min: PASS,
              max: PASS,
              label: `Pass ${way} · {n}/3`,
              // The value of MINI_INPUT. Importing it would change the compiled rules.
              move: ['pass', '$mini'],
              suggest: myTurn ? suggestions(v.cards) : undefined,
              a11y: { label: `Pass three cards ${way} to {${to}}`, thing: 'passing' },
            },
          },
        ],
      };
    }

    const prev = v.done[v.done.length - 1];
    const last = prev ? { plays: prev, winner: winnerOf(prev) } : null;
    const options = myTurn ? legal(v.cards, v) : [];
    const pot = pointsIn(v.trick);
    const best = trickWinner(v.trick);
    const total = v.taken.reduce((a, b) => a + b, 0);
    const shooter = total > 0 ? v.taken.indexOf(total) : -1;
    const t = miniTrick(ctx, {
      hand: v.cards,
      trick: v.trick,
      play: (c) => ['play', c],
      legal: options,
      most: HAND,
      last,
      center:
        pot && small
          ? { label: 'Points', value: pot, mark: 'heart', a11y: `${pts(pot)} in this trick` }
          : undefined,
      about: (c, wins) => {
        const all = pot + pointsOf(c);
        const closes = v.trick.length === 3;
        return [
          !!best &&
            all > 0 &&
            (wins
              ? `${closes ? 'you take' : 'you would take'} ${pts(all)}`
              : `{${best.seat}} ${closes ? 'takes' : 'would take'} ${pts(all)}`),
          suitOf(c) === 'H' && !v.broken && 'breaks hearts',
          !!got?.includes(c) && 'just received',
        ];
      },
    });
    let prompt = t.prompt ?? '';
    const took = last ? pointsIn(last.plays) : 0;
    const news = last ? `{${last.winner}} took ${took ? pts(took) : 'it'}` : '';
    if (!v.trick.length) {
      if (!last) {
        if (myTurn)
          prompt = small
            ? 'Lead the two of clubs'
            : `${directionOf(v.hand) ? '' : 'No passing. '}Lead the two of clubs`;
        else prompt = directionOf(v.hand) ? '' : 'No passing this hand';
      } else if (myTurn) prompt = small ? `${news}. Lead` : `${news}. Your lead`;
      else prompt = took ? news : `{${last.winner}} took the trick`;
    } else if (myTurn && !v.done.length && suitOf(options[0]) !== suitOf(v.trick[0].card))
      prompt = `No ${suitName(suitOf(v.trick[0].card))}. Play a card without points`;

    const status: MiniPart = {
      optional: true,
      a11y: 'This hand',
      stats: [
        {
          mark: 'heart',
          label: v.broken ? 'Broken' : 'Not broken',
          a11y: v.broken ? 'Hearts are broken' : 'Hearts are not broken',
        },
        ...(watching
          ? []
          : [
              {
                label: 'Taken',
                value: v.taken[me],
                a11y: `You took ${pts(v.taken[me])} this hand`,
              },
            ]),
        v.target
          ? { label: 'To', value: v.target, a11y: `Game ends at ${v.target}` }
          : { label: 'Trick', value: Math.min(HAND, v.done.length + 1), of: HAND },
      ],
    };
    const queenGone = v.done.some((d) => d.some((p) => p.card === QUEEN));
    // A trick laid out in a cross leaves no room for two rows of cards.
    const shown = v.trick.length ? v.trick : (prev ?? []);
    const row: MiniPart = {
      a11y: t.parts[0].a11y,
      table: {
        look: 'row',
        most: 4,
        piles: [...order.slice(1), me].map((seat) => {
          const k = shown.findIndex((p) => p.seat === seat);
          const card = k < 0 ? null : shown[k].card;
          const won = !v.trick.length && last?.winner === seat;
          return {
            seat,
            card,
            won,
            label: won && took ? `+${took}` : k === 0 ? 'Led' : undefined,
            a11y: {
              label: card ? `{${seat}} played the ${low(card)}` : `{${seat}} has yet to play`,
              about: [k === 0 && 'led', won && 'took the trick'],
            },
          };
        }),
      },
    };
    return {
      ...t,
      prompt,
      a11y: {
        label: `Hand ${v.hand + 1}, trick ${v.done.length + 1} of ${HAND}. Points this hand: ${order.map((s) => `{${s}} ${v.taken[s]}`).join(', ')}`,
        about: [
          (t.a11y as string | undefined) ?? false,
          pot > 0 ? `${pts(pot)} in the trick` : !!got && `you got the ${and(got.map(low))}`,
          v.broken ? 'hearts are broken' : 'hearts are not broken',
          shooter >= 0 && total >= 13
            ? `{${shooter}} took every point so far, ${MOON - total} left`
            : queenGone && 'the queen of spades has been played',
          goal,
        ],
      },
      parts: [status, small || watching ? t.parts[0] : row, ...hand],
      moves: (t.moves as MiniTap[]).map((m) => {
        const c = m.move![1] as PlayingCard;
        return { ...m, a11y: { ...(m.a11y as MiniA11y), thing: thing(c) } };
      }),
    };
  },
});

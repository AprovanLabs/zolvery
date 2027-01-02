import { defineMini, type MiniFace, type MiniTap, miniCouncil, miniSays, miniWho } from 'zolvery';
import {
  canAsk,
  couldHold,
  type Draw,
  given,
  heldBack,
  MOST_GIVEN,
  ROLE_NAMES,
  ROUNDS,
  type Round,
  remaining,
  signed,
  sum,
  tableFor,
  type View,
} from './rules';

const spoken = (n: number) => (n > 0 ? `plus ${n}` : n < 0 ? `minus ${-n}` : 'zero');
const list = (cards: readonly number[]) => cards.map(spoken).join(' and ');
/** Other ways to say a signed number. */
const ways = (n: number) =>
  n > 0 ? [`positive ${n}`] : n < 0 ? [`negative ${-n}`] : ['0', 'nothing'];

/** What a player's part in a round gives away. */
function read(r: Round, i: number, hand: number[] | null) {
  const said = r.claims[i]!;
  const out = given(r, i);
  const twins = r.claims.flatMap((c, j) => (j !== i && c === said ? [j] : []));
  const real = hand ? sum(hand) : null;
  const lied = real !== null ? real !== said : couldHold(said, out).length === 0;
  return { said, out, twins, real, lied, held: !!hand && heldBack(hand, out) };
}

export default defineMini<View>({
  accent: 'sky',
  players: 4,
  watch: false,
  lines: 2,
  view(v, ctx) {
    const { me } = ctx;
    const n = v.roles.length;
    const t = tableFor(n);
    const k = v.rounds.length - 1;
    const r = v.rounds[k];
    const role = ctx.watching ? null : v.roles[me];
    const thief = role === 'thief';
    const claiming = v.phase === 'claim' && !ctx.result;
    const hand = ctx.watching ? null : r.hands[me];
    const total = hand ? sum(hand) : 0;
    const mine = hand ? remaining(hand, given(r, me))! : [];
    const last: Draw | undefined = r.draws[r.draws.length - 1];
    const clamp = (x: number) => Math.max(0, Math.min(t.top, x));
    const copycats =
      hand && r.claims[0] !== null
        ? r.claims.flatMap((c, i) => (i !== me && c === total ? [i] : []))
        : [];
    const seen = (x: Round, i: number, open: boolean) => (i === me && !open ? null : x.hands[i]);

    let secret = '';
    if (hand && claiming)
      secret =
        v.mine !== null ? `you claimed ${spoken(v.mine)}` : `your cards add up to ${spoken(total)}`;
    else if (hand && r.claims[me] !== total)
      secret = `you claimed ${spoken(r.claims[me]!)} but were dealt ${spoken(total)}`;
    else if (copycats.length)
      secret = `${miniWho(copycats)} claimed your ${spoken(total)}, which is a lie`;

    const toGo = t.draws - r.draws.length;
    const c = miniCouncil(ctx, {
      role: role && {
        name: ROLE_NAMES[role],
        art: thief ? { name: 'sun', tone: 'bad' } : { name: 'drop', tone: 'accent' },
        bad: thief,
        goal: thief
          ? `keep the gauge below ${t.top} for ${ROUNDS} rounds`
          : `fill the gauge to ${t.top} within ${ROUNDS} rounds`,
        secret,
      },
      stats: [
        { label: 'Gauge', value: v.gauge, of: t.top, a11y: `Gauge at ${v.gauge} of ${t.top}` },
        ...(ctx.result || claiming
          ? []
          : [
              {
                label: 'To go',
                value: toGo,
                a11y: `${toGo} ${toGo === 1 ? 'card' : 'cards'} to go`,
              },
            ]),
      ],
      seat(i, { open, over }) {
        const past = v.rounds.flatMap((x, j) => {
          if (x.claims[0] === null || (j === k && !over)) return [];
          const e = read(x, i, seen(x, i, open));
          return [
            `round ${j + 1}: claimed ${spoken(e.said)}${e.lied ? (e.real !== null ? `, held ${spoken(e.real)}` : ', a lie') : ''}${e.out.length ? `, gave ${list(e.out)}` : ''}${e.held ? ', held back' : ''}`,
          ];
        });
        if (over) {
          const known = v.roles[i];
          return { role: known && ROLE_NAMES[known], on: known === 'thief', past };
        }
        const base = {
          on: !claiming && (v.giver ?? v.asker) === i,
          done: claiming && v.ready[i] && 'ready',
          about: [claiming && v.asker === i && 'asks first'],
          past,
        };
        // While claims are secret, seats still show how the last round went.
        const x = claiming ? v.rounds[k - 1] : r;
        if (!x || x.claims[0] === null)
          return { ...base, tag: claiming && v.asker === i && 'Asks first' };
        const shown = claiming ? seen(x, i, open) : null;
        const e = read(x, i, shown);
        const clash = !e.lied && e.real === null && e.twins.length > 0;
        let note = e.out.length ? `gave ${list(e.out)}` : '';
        let tag = signed(e.said);
        if (e.lied) {
          note = e.real !== null ? `lied, had ${spoken(e.real)}` : 'lied';
          tag += ' lied';
        } else if (e.held) {
          note = 'held back';
          tag += ' held';
        } else if (clash && !e.out.length) note = `same as ${miniWho(e.twins)}`;
        else if (shown && e.out.length) note = 'honest';
        return {
          ...base,
          tag,
          secret: !e.lied && copycats.includes(i) && 'lying',
          note: `${claiming ? 'claimed' : 'claims'} ${spoken(e.said)}${note ? `, ${note}` : ''}`,
          about: [
            ...base.about,
            (e.lied || e.held) && e.out.length > 0 && `gave ${list(e.out)}`,
            !claiming && e.out.length >= MOST_GIVEN && 'has given two cards',
          ],
        };
      },
    });

    const exposed = () => {
      const x = v.rounds[k - 1];
      const who = x.claims.flatMap((_, i) => {
        const h = given(x, i).length ? seen(x, i, c.open) : null;
        if (!h) return [];
        const e = read(x, i, h);
        return e.lied ? [`{${i}} lied`] : e.held ? [`{${i}} held back`] : [];
      });
      return `Round ${k}: ${who.length ? who.join(', ') : 'every hand shown was honest'}`;
    };
    const gauge = `gauge at ${v.gauge} of ${t.top}`;

    if (c.over) {
      const news = !v.winner
        ? 'The game ended early'
        : v.winner === 'keeper'
          ? 'The reservoir is full'
          : v.gauge <= 0
            ? 'The reservoir ran dry'
            : `The rounds ran out ${t.top - v.gauge} short of full`;
      return c.view({ prompt: news, about: news, facts: [gauge] });
    }

    const common = {
      about: `Round ${k + 1} of ${ROUNDS}, ${gauge}`,
      news: last
        ? `{${last.by}} asked {${last.from}} and got ${spoken(last.card)}`
        : k > 0
          ? exposed()
          : `${t.thieves === 1 ? 'One of you is' : 'Two of you are'} secretly a Thief`,
    };
    const cards: MiniFace[] = mine.map((x) =>
      c.open
        ? {
            label: signed(x),
            mark: x > 0 ? 'up' : x < 0 ? 'down' : 'minus',
            tone: x > 0 ? 'accent' : x < 0 ? 'bad' : 'light',
            a11y: { label: `${spoken(x)} card`, value: x },
          }
        : { back: true },
    );
    const deck = hand
      ? [
          {
            a11y: c.open ? `Your hand, dealt as ${spoken(total)}` : 'Your hand',
            hand: { cards, most: 3 },
          },
        ]
      : [];

    if (claiming) {
      const step = c.talk({
        stances: false,
        quiet: false,
        cols: 3,
        prompt: `Your cards total ${signed(total)}. What do you claim?`,
        claims: t.totals.map((x) => ({
          is: x,
          label: signed(x),
          says: `Claim ${spoken(x)}`,
          about: [x === total && 'your true total'],
          aliases: [spoken(x), `say ${spoken(x)}`, `i have ${spoken(x)}`, ...ways(x)],
        })),
        say: (s) => ['claim', s.claim],
      });
      return c.view({
        ...common,
        ...step,
        prompt: c.acting ? step.prompt : 'Waiting for the other claims',
        secret: true,
        covered: 'Show your role to see your cards',
        facts: ['each total in play goes to exactly one player'],
        board: deck.map((d) => ({ ...d, optional: true })),
        players: c.acting ? 'optional' : true,
      });
    }

    if (c.acting && v.phase === 'ask')
      return c.view({
        ...common,
        ...c.vote({
          vote: (i) => ['ask', i],
          can: (i) => canAsk(r, me, i),
          does: 'Ask {who} for a card',
          aliases: ['ask {who}', 'pick {who}', 'choose {who}'],
          icon: 'draw',
          prompt: 'Choose someone to ask for a card',
        }),
        facts: [`${toGo} ${toGo === 1 ? 'card' : 'cards'} to go this round`],
      });

    if (c.acting) {
      const moves: MiniTap[] = mine.flatMap((x, i) => {
        if (mine.indexOf(x) !== i) return [];
        const to = clamp(v.gauge + x);
        return [
          {
            to: `hand:${i}`,
            move: ['give', x],
            a11y: {
              label: `Give ${spoken(x)}`,
              icon: 'card',
              value: x,
              aliases: [
                spoken(x),
                `play ${spoken(x)}`,
                ...ways(x).map((w) => `give ${w}`),
                ...ways(x),
              ].slice(0, 6),
              about: [
                to >= t.top
                  ? 'fills the gauge'
                  : to <= 0
                    ? 'empties the gauge'
                    : `takes the gauge to ${to}`,
              ],
            },
          },
        ];
      });
      return c.view({
        ...common,
        prompt: `{${v.asker}} asked you. Choose a card to give`,
        secret: true,
        covered: 'Show your role to see your cards',
        players: 'optional',
        parts: deck,
        moves,
      });
    }

    return c.view({
      ...common,
      prompt:
        v.phase === 'give'
          ? `{${v.asker}} asked {${v.giver}} for a card`
          : `${miniSays(v.asker, 'are', 'is')} choosing whom to ask`,
      board: deck.map((d) => ({ ...d, optional: true })),
    });
  },
});

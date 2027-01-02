import {
  cardName,
  defineMini,
  MINI_INPUT,
  MINI_SUITS,
  type MiniFace,
  type MiniMove,
  type MiniPart,
  type MiniPile,
  type MiniTap,
  miniButton,
  miniGrid,
  type PlayingCard,
  splitSums,
  suitOf,
} from 'zolvery';
import { worthOf } from './bot';
import {
  type Act,
  actsFor,
  building,
  idOf,
  type Played,
  type Spot,
  type Tally,
  tally,
  type View,
  value,
} from './rules';

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const low = (c: PlayingCard) => cardName(c).toLowerCase();
const rank = (c: PlayingCard) => low(c).split(' ')[0];
const RANKS = ['', 'ace', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const thing = (c: PlayingCard) =>
  c === 'TD' ? 'big' : c === '2S' ? 'little' : c[0] === 'A' ? 'ace' : undefined;
const face = (card: PlayingCard): MiniFace => ({
  card,
  a11y: { value: value(card), thing: thing(card) },
});
const sure = (t: Tally) => t.aces + (t.big ? 2 : 0) + (t.little ? 1 : 0) + t.sweeps;
const and = (l: string[]) =>
  l.length < 2 ? (l[0] ?? '') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`;
const spotSaid = (s: Spot) =>
  s.owner === null ? `the ${low(idOf(s))}` : `the build of ${s.value}`;
const spotShort = (s: Spot) => (s.owner === null ? rank(idOf(s)) : `build ${s.value}`);

function news(p: Played) {
  const who = `{${p.seat}}`;
  if (p.kind === 'lay') return `${who} laid down the ${low(p.card)}`;
  if (p.kind === 'build') return `${who} built ${p.total}`;
  if (p.sweep) return `${who} swept the table`;
  return `${who} took ${plural(p.cards.length + 1, 'card')}`;
}

/** The arithmetic of a play, such as "5 + 3". */
function sumOf(a: Act, spots: Spot[]) {
  const v = value(a.card);
  const text = (vals: number[]) =>
    vals.map((x) => (x === 10 ? '10' : ' A23456789TJQK'[x])).join('+');
  if (a.build !== undefined) {
    const old = spots.find((s) => s.owner !== null);
    if (old && old.value !== a.build) return text([old.value, v]);
    const vals = [v, ...spots.filter((s) => s !== old).map((s) => s.value)];
    const parts = (splitSums(vals, a.build, (x) => x) ?? [vals]).map(text);
    return (old ? [`${a.build}`, ...parts] : parts).join(', ');
  }
  const same = spots.filter((s) => s.value === v).map((s) => text([s.value]));
  const rest = spots.filter((s) => s.value !== v).map((s) => s.value);
  const groups = rest.length ? (splitSums(rest, v, (x) => x) ?? [rest]) : [];
  return [...same, ...groups.map(text)].join(', ');
}

function fit(text: string, most: number, other: string) {
  return text.length <= most ? text : other.slice(0, most);
}

export default defineMini<View>({
  accent: 'leaf',
  watch: false,
  things: {
    big: {
      about: ['Big Cassino, worth 2 points'],
      aliases: ['big cassino', 'big casino', 'good ten'],
    },
    little: {
      about: ['Little Cassino, worth 1 point'],
      aliases: ['little cassino', 'little casino', 'good two'],
    },
    ace: { about: ['worth 1 point'] },
    take: { icon: 'attack', aliases: ['take', 'capture', 'fish'] },
    build: { icon: 'build', aliases: ['build'] },
    lay: { icon: 'place', aliases: ['trail', 'lay down', 'discard'] },
  },
  view(v, { me, myTurn, result, watching }) {
    const them = 1 - me;
    const last: Played | undefined = v.plays[v.plays.length - 1];
    const said = last ? news(last) : '';

    if (v.tally) {
      const [x, y] = [v.tally[me], v.tally[them]];
      const next = miniButton('Deal again', ['next'], 'next', 'Start the next deal');
      const rows: [string, (t: Tally, o: Tally) => [number, number]][] = [
        ['Cards', (t, o) => [t.cards, t.cards > o.cards ? 3 : 0]],
        ['Spades', (t, o) => [t.spades, t.spades > o.spades ? 1 : 0]],
        ['Aces', (t) => [t.aces, t.aces]],
        ['Big 10', (t) => [t.big ? 2 : 0, t.big ? 2 : 0]],
        ['Little 2', (t) => [t.little ? 1 : 0, t.little ? 1 : 0]],
        ['Sweeps', (t) => [t.sweeps, t.sweeps]],
      ];
      const named = ['cards', 'spades', 'aces', 'Big Cassino', 'Little Cassino', 'sweeps'];
      const parts: MiniPart[] = [
        {
          a11y: 'Score for this deal',
          ...miniGrid(
            rows.length + 1,
            2,
            (_, r, c) => {
              const seat = c ? them : me;
              if (!r) return { piece: { seat, a11y: `{${seat}}` } };
              const [n, got] = rows[r - 1][1](v.tally![seat], v.tally![1 - seat]);
              const counted = r <= 3 || r === 6;
              return {
                text: n ? `${n}` : '–',
                tint: got ? seat : undefined,
                faint: !got,
                a11y: {
                  label: `{${seat}}, ${named[r - 1]}${counted ? ` ${n}` : ''}`,
                  about: [got ? `scores ${got}` : 'scores nothing'],
                },
              };
            },
            { look: 'tiles', wide: 2.2, clues: { left: ['', ...rows.map((r) => r[0])] } },
          ),
        },
      ];
      if (!result && myTurn) parts.push(next.part);
      return {
        scores: v.scores,
        unit: 'points',
        prompt: v.target ? `Deal ${v.deal + 1}: ${x.points} to ${y.points}` : undefined,
        a11y: {
          label: `This deal, {${me}} scored ${x.points} and {${them}} scored ${y.points}`,
          about: [
            v.rest > 0 && v.last !== null && `{${v.last}} got the last ${plural(v.rest, 'card')}`,
            !!v.target && `first to ${v.target} wins`,
          ],
        },
        parts,
        moves: next.moves,
      };
    }

    const now = tally(v.taken, v.sweeps);
    const final = !v.stock && v.left[0] + v.left[1] === 1;
    const menu = 8;
    const byId = new Map(v.spots.map((s) => [idOf(s), s]));
    const spotsOf = (a: Act) => a.on.map((c) => byId.get(c)!);
    const cardsIn = (a: Act) => spotsOf(a).flatMap((s) => s.cards);

    const all = myTurn ? v.cards.map((c) => actsFor(v.cards, v.spots, me, c)) : [];
    const anyUse = all.some((l) => l.some((a) => a.on.length));
    // A table past the limit goes on in a second one, with the cards that can be used first.
    const ROOM = 23;
    let shown = v.spots;
    if (shown.length > ROOM) {
      const used = new Set(all.flat().flatMap((a) => a.on));
      shown = [
        ...shown.filter((s) => used.has(idOf(s))),
        ...shown.filter((s) => !used.has(idOf(s))),
      ].slice(0, ROOM + 24);
    }
    const beyond = new Set(shown.slice(ROOM).map(idOf));
    const spotAt = (id: ReturnType<typeof idOf>) => `${beyond.has(id) ? 'more' : 'table'}:${id}`;
    // A crowded table leaves fewer moves for each spot.
    const each = beyond.size ? 2 : menu;

    const moves: MiniMove[] = [];
    const labels = new Set<string>();
    const unique = (text: string) => {
      let out = text.slice(0, 80);
      for (let k = 2; labels.has(out); k++) out = `${text.slice(0, 74)} (${k})`;
      labels.add(out);
      return out;
    };

    all.forEach((list, i) => {
      const card = v.cards[i];
      const from = `hand:${i}`;
      const lay = list.find((a) => !a.on.length);
      const gain = (a: Act) =>
        a.build === undefined ? 100 + worthOf(cardsIn(a)) : worthOf(cardsIn(a));
      const uses = list
        .filter((a) => a.on.length)
        .map((a) => ({ a, g: gain(a) }))
        .sort((p, q) => q.g - p.g)
        .map((p) => p.a);

      const described = new Map<Act, Omit<MiniTap, 'to' | 'from'>>();
      const describe = (a: Act) => {
        const had = described.get(a);
        if (had) return had;
        const spots = spotsOf(a);
        const got = cardsIn(a);
        const sum = sumOf(a, spots);
        const n = got.length + 1;
        const sweep = a.build === undefined && spots.length === v.spots.length && !final;
        let label: string;
        let short: string;
        let about: (string | false)[];
        if (a.build === undefined) {
          const head = sweep ? 'Sweep' : `Take ${n}`;
          short = fit(`${head}: ${sum}`, 40, head);
          const tail = ` with the ${low(card)}`;
          label = fit(
            `Take ${and(spots.map(spotSaid))}${tail}`,
            80,
            fit(`Take ${and(spots.map(spotShort))}${tail}`, 80, `Take ${n} cards${tail}`),
          );
          const haul = [...got, card];
          const pts = haul.reduce(
            (k, c) => k + (c === 'TD' ? 2 : c === '2S' || c[0] === 'A' ? 1 : 0),
            0,
          );
          about = [
            spots.length > 1 && sum.length < 80 && `captures ${sum.replace(/\+/g, ' + ')}`,
            `adds ${plural(n, 'card')} to your pile`,
            pts > 0 && `worth ${plural(pts, 'point')}`,
            sweep && 'sweeps the table for 1 point',
          ];
        } else {
          const b = building(card, spots, a.build, me) as Spot;
          const old = spots.find((s) => s.owner !== null);
          const verb = old && old.value !== a.build ? 'Raise to' : b.fixed ? 'Double' : 'Build';
          short = fit(`${verb} ${a.build}: ${sum}`, 40, `${verb} ${a.build}`);
          label = fit(
            `Build ${a.build} with the ${low(card)} on ${and(spots.map(spotSaid))}`,
            80,
            fit(
              `Build ${a.build} with the ${low(card)} on ${and(spots.map(spotShort))}`,
              80,
              `Build ${a.build} with the ${low(card)} and ${got.length} cards`,
            ),
          );
          about = [
            sum.length < 90 && `makes ${sum.replace(/\+/g, ' + ')}`,
            `take it later with your ${RANKS[a.build]}`,
            b.fixed && "doubled, so it can't be raised",
            !!old && old.owner !== me && 'takes over their build',
          ];
        }
        const d: Omit<MiniTap, 'to' | 'from'> = {
          move: ['play', { ...a }],
          label: short,
          mark:
            spots.length === 1 && spots[0].owner === null
              ? MINI_SUITS[suitOf(idOf(spots[0]))]
              : undefined,
          a11y: {
            label: unique(label),
            thing: a.build === undefined ? 'take' : 'build',
            value: a.build ?? n,
            about,
          },
        };
        described.set(a, d);
        return d;
      };

      const ask = lay ? 'Pick a card on the table, or lay it down' : 'Pick a card on the table';
      const layWords = {
        label: `Lay down the ${low(card)}`,
        thing: 'lay',
        about: ['leaves it on the table'],
      };
      const layMove: MiniTap['move'] = ['play', { card, on: [] }];
      const offered = new Set<Act>();
      for (const s of shown) {
        const id = idOf(s);
        const here = uses.filter((a) => a.on.includes(id));
        if (!here.length) continue;
        const takes = here.filter((a) => a.build === undefined);
        const builds = here.filter((a) => a.build !== undefined);
        // The largest capture, then one of each build, then smaller captures.
        const kinds: Act[] = [];
        for (const b of builds) if (!kinds.some((k) => k.build === b.build)) kinds.push(b);
        const first = [...takes.slice(0, 1), ...kinds];
        const pick = [...first, ...here.filter((a) => !first.includes(a))].slice(0, each);
        for (const a of pick) {
          offered.add(a);
          const d = describe(a);
          moves.push({
            ...d,
            label: pick.length > 1 ? d.label : undefined,
            from,
            to: spotAt(id),
            ask,
          });
        }
      }
      // Whatever the menus leave out can be put together by hand.
      const v1 = value(card);
      const totals = [...new Set(uses.flatMap((a) => (a.build === undefined ? [] : [a.build])))];
      const takes = uses.filter((a) => a.build === undefined);
      const more =
        uses.some((a) => !offered.has(a)) ||
        (v1 <= 10 && takes.filter((a) => a.on.length > 1).length > 1) ||
        totals.some((t) => uses.filter((a) => a.build === t).length > 1);
      if (more) {
        const free = (total: number | undefined) => {
          const top = total ?? v1;
          const open = shown.filter((s) =>
            s.owner === null
              ? s.value <= top
              : s.value === top || (total !== undefined && s.value < top),
          );
          const ids = open.map(idOf).slice(0, 40);
          if (!ids.length) return;
          moves.push({
            pick: {
              after: from,
              via: 'Combine cards',
              ask: `Pick table cards for the ${low(card)}`,
              from: ids.map(spotAt),
              values: ids,
              min: 1,
              max: ids.length,
              suggest: [],
              label: total === undefined ? 'Take' : `Build ${total}`,
              move: [
                'play',
                total === undefined
                  ? { card, on: MINI_INPUT }
                  : { card, on: MINI_INPUT, build: total },
              ],
              a11y: {
                label:
                  total === undefined
                    ? `Choose cards to take with the ${low(card)}`
                    : `Choose cards to build ${total} with the ${low(card)}`,
                thing: total === undefined ? 'take' : 'build',
                about: [
                  total === undefined
                    ? `each group must add up to ${v1}`
                    : `with this card they must add up to ${total}`,
                ],
              },
            },
          });
        };
        if (takes.length) free(undefined);
        for (const t of totals.sort((x, y) => x - y)) free(t);
      }
      if (lay)
        moves.push(
          anyUse
            ? { from, to: 'table:lay', move: layMove, ask, a11y: layWords }
            : { to: from, move: layMove, a11y: layWords },
        );
    });

    const reached = new Set(moves.flatMap((m) => ('to' in m ? [m.to] : [])));
    const every: MiniPile[] = shown.map((s) => {
      const id = idOf(s);
      if (s.owner === null) return { id, card: face(id) };
      const list = s.cards.map(low).join(', ');
      return {
        id,
        card: face(s.cards[s.cards.length - 1]),
        count: s.cards.length,
        value: s.value,
        seat: s.owner,
        label: 'Build',
        a11y: {
          label: `{${s.owner}'s} build of ${s.value}`,
          value: s.value,
          about: [
            list.length <= 100 ? list : plural(s.cards.length, 'card'),
            s.fixed && "doubled, can't be raised",
          ],
        },
      };
    });
    const piles = every.slice(0, ROOM);
    const extra = every.slice(ROOM);
    if (reached.has('table:lay'))
      piles.push({
        id: 'lay',
        card: null,
        label: 'Lay down',
        a11y: 'Open space to lay a card down',
      });
    if (!piles.length)
      piles.push({ card: null, label: 'Table is clear', a11y: 'The table is clear' });

    const handNo = 6 - v.stock / 8;
    const mine = v.spots.find((s) => s.owner === me && !watching);
    const parts: MiniPart[] = [
      {
        optional: true,
        a11y: 'Progress',
        stats: [
          { label: 'Hand', value: handNo, of: 6 },
          v.target
            ? { label: 'Goal', value: v.target, a11y: `First to ${v.target} wins` }
            : {
                label: watching ? 'Spades' : 'Your spades',
                value: now[me].spades,
                a11y: `Spades taken: {${me}} ${now[me].spades}, {${them}} ${now[them].spades}`,
              },
        ],
      },
      {
        a11y: 'Table',
        table: {
          piles,
          look: 'spread',
          most: Math.max(5, Math.min(piles.length, 10)),
        },
      },
    ];
    if (extra.length)
      parts.push({
        id: 'more',
        a11y: 'Rest of the table',
        table: { piles: extra, look: 'spread', most: Math.min(extra.length, 10) },
      });
    if (!watching) parts.push({ a11y: 'Your hand', hand: { cards: v.cards.map(face), most: 4 } });

    const prompt = result
      ? undefined
      : !myTurn
        ? said
        : said && last.seat !== me
          ? said
          : !v.spots.length
            ? 'The table is empty. Lay a card down'
            : anyUse
              ? 'Pick a card to play'
              : 'Nothing to take. Lay a card down';
    return {
      scores: v.target ? v.scores : now.map(sure),
      unit: 'points',
      prompt,
      a11y: {
        label: `Hand ${handNo} of 6. Cards taken: {${me}} ${now[me].cards}, {${them}} ${now[them].cards}`,
        about: [
          mine && `you have a build of ${mine.value} waiting`,
          !v.stock && 'last hand: leftover cards go to whoever captured last',
          !!v.target && `first to ${v.target} wins`,
        ],
      },
      parts,
      moves,
    };
  },
});

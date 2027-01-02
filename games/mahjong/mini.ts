import {
  defineMini,
  MAHJONG,
  type MiniChoice,
  type MiniFace,
  type MiniPart,
  type MiniTap,
  type MiniTone,
  mahjongName,
  mahjongRank,
  miniRecap,
  type MahjongTile as T,
  without,
} from 'zolvery';
import {
  after,
  canWin,
  claimed,
  held,
  isRun,
  kongsFor,
  need,
  SEATS,
  type Take,
  type View,
  WINDS,
  windOf,
} from './rules';

const SUITS: Record<string, [short: string, one: string, many: string, tone: MiniTone]> = {
  d: ['dots', 'dot', 'dots', 'blue'],
  b: ['bam', 'bamboo', 'bamboo', 'green'],
  c: ['char', 'character', 'characters', 'red'],
};
const DRAGONS: [string, MiniTone][] = [
  ['Red', 'red'],
  ['Grn', 'green'],
  ['Wht', 'gray'],
];

const lower = (t: T) => (t[1] === 'w' ? mahjongName(t) : mahjongName(t).toLowerCase());
const cut = (t: string, n = 100) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
const run = (t: T) => [0, 1, 2].map((k) => mahjongRank(t) + k).join('-');

function face(t: T, more: Partial<MiniFace> = {}): MiniFace {
  const r = mahjongRank(t);
  const suit = SUITS[t[1]];
  const look: MiniFace = suit
    ? { label: String(r), sub: suit[0], tone: suit[3] }
    : t[1] === 'w'
      ? { label: WINDS[r - 1][0], sub: 'wind', tone: 'dark' }
      : { label: DRAGONS[r - 1][0], sub: 'dragon', tone: DRAGONS[r - 1][1] };
  return { ...look, a11y: mahjongName(t), ...more };
}

function names(t: T): string[] {
  const r = mahjongRank(t);
  const suit = SUITS[t[1]];
  if (suit)
    return [`${r} ${suit[1]}`, `${r} ${suit[2]}`, `${r} of ${suit[2]}`, `discard ${r} ${suit[1]}`];
  const word = mahjongName(t).split(' ')[0].toLowerCase();
  return t[1] === 'w'
    ? [word, `${word} wind`, `discard ${word}`]
    : [lower(t), `${word} dragon tile`];
}

const setName = (tiles: readonly T[]) =>
  isRun(tiles)
    ? `run ${run(tiles[0])} of ${SUITS[tiles[0][1]][2]}`
    : `${tiles.length === 4 ? 'four' : 'three'} alike of ${lower(tiles[0])}`;
const short = (tiles: readonly T[]) =>
  isRun(tiles)
    ? `${run(tiles[0])} ${SUITS[tiles[0][1]][0]}`
    : `${tiles.length}× ${face(tiles[0]).label} ${face(tiles[0]).sub}`;

const WIN = {
  label: 'Mahjong!',
  icon: 'score' as const,
  aliases: ['mahjong', 'win', 'I win', 'declare mahjong', 'take the win'],
  about: ['wins the hand'],
  caution: false as const,
};

export default defineMini<View>({
  scored: true,
  accent: 'leaf',
  players: 4,
  watch: false,
  view(v, ctx) {
    const { me, myTurn, result, watching } = ctx;
    if (v.phase === 'over' || result) {
      const w = v.won;
      const prompt = w
        ? `{${w.seat}} {${w.seat}:win|wins} ${w.points} points`
        : result?.forfeit !== undefined
          ? 'The match ended early'
          : 'The wall ran out';
      const about = w
        ? [
            w.from === null
              ? `drew the ${lower(w.tile)}`
              : `took the ${lower(w.tile)} from {${w.from}}`,
            ...w.lines.slice(1, 5).map((l) => `${l.label} +${l.points}`),
          ]
        : ['nobody won this hand'];
      const won: MiniPart[] = w
        ? [
            {
              id: 'won',
              a11y: 'Winning hand',
              table: {
                piles: w.groups.map((g) => ({
                  card: face(g[0]),
                  label: short(g).slice(0, 16),
                  a11y: g.length === 2 ? `pair of ${lower(g[0])}` : setName(g),
                })),
              },
            },
          ]
        : [];
      if (v.length === 1)
        return {
          prompt,
          a11y: { label: prompt, about },
          parts: w
            ? [
                ...won,
                {
                  a11y: 'Scoring',
                  choices: {
                    look: 'list',
                    items: w.lines.slice(0, 5).map((l) => ({ label: l.label, value: l.points })),
                  },
                },
              ]
            : [{ stats: [{ label: 'Tiles left', value: v.left }] }],
        };
      const recap = miniRecap(ctx, {
        prompt,
        about,
        rows: SEATS.map((seat) => ({
          seat,
          change: v.history[v.hand]?.[seat] ?? 0,
          ...(v.length > 1 ? { total: v.scores[seat] } : {}),
        })),
        next: v.phase === 'over' ? ['next'] : undefined,
        nextLabel: `Deal hand ${v.hand + 2}`,
      });
      const moves = (recap.moves ?? []).map((m) => ({
        ...m,
        a11y: {
          label: `Deal hand ${v.hand + 2}`,
          icon: 'right' as const,
          aliases: ['next', 'next hand', 'continue', 'deal'],
        },
      }));
      const parts: MiniPart[] = [...(recap.parts ?? [])];
      parts.unshift(...won.map((p) => ({ ...p, optional: true })));
      return { ...recap, parts, moves };
    }

    const mine = watching ? [] : v.melds[me];
    const n = need(mine);
    const last = v.discards[v.discards.length - 1];
    const playing = myTurn && v.phase === 'play';
    const offering = myTurn && v.phase === 'claim' && v.offers.length > 0 && !!last;
    const winning = playing && !!v.drawn && canWin(v.tiles, mine);
    const kongs = playing ? kongsFor(v.tiles, mine, v.left) : [];
    const news = !last
      ? ''
      : last.by !== undefined
        ? `{${last.by}} took the ${lower(last.tile)}`
        : `{${last.seat}} discarded the ${lower(last.tile)}`;

    const parts: MiniPart[] = [];
    const moves: MiniTap[] = [];
    const items: MiniChoice[] = [];
    const offer = (id: string, item: Omit<MiniChoice, 'id'>, move: MiniTap) => {
      items.push({ id, ...item });
      moves.push({ to: `act:${id}`, ...move });
    };

    const order = [3, 2, 1, 0].map((k) => after(me, k));
    parts.push({
      id: 'table',
      a11y: 'Latest discards',
      table: {
        look: 'row',
        piles: order.map((seat) => {
          const thrown = v.discards.filter((d) => d.seat === seat && d.by === undefined);
          const top = thrown[thrown.length - 1];
          const sets = v.melds[seat];
          return {
            id: `s${seat}`,
            seat,
            card: top ? face(top.tile) : null,
            label: sets.length
              ? `${sets.length} ${sets.length === 1 ? 'set' : 'sets'}`
              : WINDS[windOf(seat, v.hand)],
            won: !!top && top === last,
            a11y: {
              label: top
                ? `{${seat}'s} latest discard: ${lower(top.tile)}`
                : `{${seat}} {${seat}:have|has} no discards`,
              about: [
                `${WINDS[windOf(seat, v.hand)]} wind`,
                ...sets.slice(0, 3).map((m) => `shows ${setName(m.tiles)}`),
                thrown.length > 1 &&
                  cut(
                    `earlier: ${thrown
                      .slice(-6, -1)
                      .map((d) => lower(d.tile))
                      .join(', ')}`,
                  ),
              ],
            },
          };
        }),
      },
    });

    if (offering) {
      const at = v.discards.length;
      const claim = (take: Take | 'pass'): MiniTap['move'] => ['claim', { at, take }];
      const runs = v.offers.filter((o) => !['win', 'three', 'four'].includes(o));
      const tile = lower(last.tile);
      v.offers.forEach((o, i) => {
        if (o === 'win')
          offer('win', { label: 'Mahjong!', main: true }, { move: claim(o), a11y: WIN });
        else if (o === 'three')
          offer(
            'three',
            { label: 'Three alike' },
            {
              move: claim(o),
              a11y: {
                label: `Take for three alike of ${tile}`,
                icon: 'draw',
                aliases: ['three alike', 'three of a kind', 'pung', 'pong', 'triplet'],
              },
            },
          );
        else if (o === 'four')
          offer(
            'four',
            { label: 'Four alike' },
            {
              move: claim(o),
              a11y: {
                label: `Take for four alike of ${tile}`,
                icon: 'draw',
                aliases: ['four alike', 'four of a kind', 'kong'],
                about: ['earns an extra draw'],
              },
            },
          );
        else {
          const r = run(o);
          offer(
            `r${i}`,
            { label: `Run ${r}` },
            {
              move: claim(o),
              a11y: {
                label: `Take for a ${setName(claimed(last.tile, o))}`,
                icon: 'draw',
                aliases: [
                  `run ${r}`,
                  r,
                  ...(runs.length === 1 ? ['run', 'chow', 'chi', 'sequence'] : [`chow ${r}`]),
                ],
              },
            },
          );
        }
      });
      offer(
        'pass',
        { label: 'Pass' },
        { move: claim('pass'), a11y: { label: 'Pass', icon: 'pass' } },
      );
    }
    if (winning) offer('win', { label: 'Mahjong!', main: true }, { move: ['win'], a11y: WIN });
    for (const k of kongs)
      offer(
        `k${k}`,
        { label: `Four of ${face(k).label} ${face(k).sub}` },
        {
          move: ['kong', k],
          a11y: {
            label: `Make four of ${lower(k)}`,
            icon: 'build',
            aliases:
              kongs.length === 1
                ? ['make four', 'four alike', 'four of a kind', 'kong']
                : [`kong ${lower(k)}`],
            about: ['earns an extra draw'],
          },
        },
      );
    if (items.length)
      parts.push({
        id: 'act',
        a11y: offering ? 'Claims' : 'Actions',
        choices: { items, cols: Math.min(items.length, items.length === 4 ? 2 : 3) },
      });

    if (!watching) {
      parts.push({
        a11y: 'Your tiles',
        hand: {
          look: 'tiles',
          most: 14,
          cards: v.tiles.map((t) => face(t)),
        },
      });
      if (playing) {
        const firsts = v.tiles.flatMap((t, i) => (v.tiles[i - 1] === t ? [] : [i]));
        // The first copy of each tile speaks for the rest.
        const order = [...firsts, ...v.tiles.flatMap((_, i) => (firsts.includes(i) ? [] : [i]))];
        for (const i of order) {
          const t = v.tiles[i];
          const waits = MAHJONG.waits(without(v.tiles, t), n);
          const count = held(v.tiles, t);
          moves.push({
            to: `hand:${i}`,
            move: ['discard', t],
            a11y: {
              label: `Discard ${lower(t)}`,
              icon: 'discard',
              aliases: names(t),
              about: [
                t === v.drawn && 'just drawn',
                count > 1 && `you hold ${count}`,
                waits.length > 0 && cut(`then win on ${waits.slice(0, 4).map(lower).join(', ')}`),
              ],
            },
          });
        }
      }
    }

    const waits = !watching && v.tiles.length === n * 3 + 1 ? MAHJONG.waits(v.tiles, n) : [];
    const sets = watching ? 0 : mine.length + MAHJONG.arrange(v.tiles, n).sets.length;
    return {
      private: !watching,
      prompt: winning
        ? 'Four sets and a pair!'
        : playing
          ? 'Choose a tile to discard'
          : offering
            ? v.offers.includes('win')
              ? `The ${lower(last.tile)} completes your hand!`
              : `Take the ${lower(last.tile)}?`
            : waits.length
              ? cut(`Win on ${waits.slice(0, 2).map(lower).join(' or ')}`, 60)
              : news,
      a11y: {
        label: news || 'A new hand',
        about: [
          `${v.left} tiles left`,
          v.length > 1 && `hand ${v.hand + 1} of ${v.length}`,
          !watching && `${sets} of 4 sets`,
          playing && !!v.drawn && `you drew the ${lower(v.drawn)}`,
          waits.length > 0 && cut(`win on ${waits.slice(0, 5).map(lower).join(', ')}`),
        ],
      },
      parts,
      moves,
    };
  },
});

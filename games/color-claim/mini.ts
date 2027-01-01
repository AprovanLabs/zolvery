import { defineMini, type MiniPiece, type MiniTone, miniGrid, type PieceLayer } from 'zolvery';
import { COLORS, choices, GOAL, gain, HOMES, SIZE, type State } from './rules';

// The full game's shapes, with the nearest colors a mini board has. Black and
// white stand in for orange and blue, and answer to those names too.
const KINDS: {
  color: string;
  shape: string;
  tint: MiniTone;
  also: string[];
  art: PieceLayer;
}[] = [
  {
    color: 'red',
    shape: 'heart',
    tint: 'bad',
    also: ['pink'],
    art: { d: 'M50 78C26 60 20 50 20 38C20 20 44 18 50 32C56 18 80 20 80 38C80 50 74 60 50 78Z' },
  },
  {
    color: 'black',
    shape: 'triangle',
    tint: 'dark',
    also: ['orange', 'dark'],
    art: { d: 'M50 22L78 72H22Z' },
  },
  {
    color: 'yellow',
    shape: 'star',
    tint: 'hold',
    also: ['gold'],
    art: { d: 'M50 20L58 40L80 42L63 56L68 78L50 66L32 78L37 56L20 42L42 40Z' },
  },
  { color: 'green', shape: 'square', tint: 'good', also: ['box'], art: { d: 'M26 26H74V74H26Z' } },
  {
    color: 'white',
    shape: 'circle',
    tint: 'light',
    also: ['blue', 'round'],
    art: { d: 'M50 24C65 24 76 35 76 50C76 65 65 76 50 76C35 76 24 65 24 50C24 35 35 24 50 24Z' },
  },
  {
    color: 'purple',
    shape: 'diamond',
    tint: 'accent',
    also: ['violet'],
    art: { d: 'M50 20L80 50L50 80L20 50Z' },
  },
];
const shape = (c: number, off = false): MiniPiece =>
  off
    ? { art: `${KINDS[c].shape}-off` }
    : { art: KINDS[c].shape, tone: KINDS[c].tint === 'dark' ? 'light' : 'dark' };

const many = (n: number) => `${n} ${n === 1 ? 'tile' : 'tiles'}`;
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export default defineMini<State>({
  scored: true,
  accent: 'lilac',
  art: Object.fromEntries(
    KINDS.flatMap((k) => [
      [k.shape, [k.art]],
      [`${k.shape}-off`, [{ ...k.art, stroke: 4 }]],
    ]),
  ),
  things: {
    home: { label: 'home corner' },
    ...Object.fromEntries(
      KINDS.map((k) => [
        k.color,
        {
          label: `${k.color} ${k.shape}`,
          aliases: [k.color, k.shape, ...k.also],
        },
      ]),
    ),
  },
  view(s, { me, myTurn, result }) {
    const { tiles, owner, held, counts, last } = s;
    const open = myTurn ? choices(s) : [];
    const gains = KINDS.map((_, c) => (open.includes(c) ? gain(s, me, c) : null));
    const total = (c: number) => (gains[c] ? gains[c].took.length + gains[c].fenced.length : 0);

    const board = miniGrid(
      SIZE,
      SIZE,
      (i) => {
        const who = owner[i];
        if (who < 0) {
          const k = KINDS[tiles[i]];
          return {
            tint: k.tint,
            piece: { ...shape(tiles[i]), a11y: { label: `${k.color} ${k.shape}`, thing: k.color } },
            a11y: { about: ['unclaimed'] },
          };
        }
        return {
          tint: who,
          piece: HOMES[who] === i ? { seat: who, a11y: { thing: 'home' } } : undefined,
          a11y: { about: [`{${who}'s} patch, now ${KINDS[held[who]].color}`] },
        };
      },
      { regions: owner, flip: me === 1 },
    );

    const palette = miniGrid(
      1,
      COLORS,
      (c) => {
        const k = KINDS[c];
        const by = held.indexOf(c);
        const name = `${cap(k.color)} ${k.shape}`;
        if (by >= 0)
          return {
            tint: by,
            piece: { seat: by },
            a11y: { label: `${name}, held by {${by}}`, thing: k.color },
          };
        const n = total(c);
        return {
          tint: myTurn && !gains[c] ? 'quiet' : k.tint,
          piece: shape(c, myTurn && !gains[c]),
          a11y: {
            label: name,
            thing: k.color,
            about: [gains[c] ? `takes ${many(n)}` : myTurn && 'does not touch your patch'],
            value: gains[c] ? n : undefined,
          },
        };
      },
      {
        clues: { bottom: KINDS.map((_, c) => (gains[c] ? `+${total(c)}` : '')) },
      },
    );

    const took = last ? last.took.length + last.fenced.length : 0;
    const news = !last
      ? ''
      : took
        ? `{${last.seat}} took ${many(took)}`
        : `{${last.seat}} switched to ${KINDS[last.color].color}`;
    const left = Math.max(0, GOAL - counts[me]);
    return {
      prompt: result
        ? ''
        : !last
          ? `Pick a color. ${GOAL} tiles win`
          : myTurn
            ? `${news}. Pick a color`
            : news,
      a11y: {
        label: result
          ? `{${me}} finished holding ${many(counts[me])} of ${SIZE * SIZE}`
          : `{${me}} {${me}:need|needs} ${many(left)} more to win. {${me}'s} patch is ${KINDS[held[me]].color} and {${1 - me}'s} is ${KINDS[held[1 - me]].color}`,
        about: [
          !!last?.fenced.length && `${last.fenced.length} of the last tiles taken were fenced off`,
          `first to ${GOAL} tiles wins`,
        ],
      },
      sides: [{ seat: 0 }, { seat: 1 }],
      parts: [
        { ...board, a11y: 'Board' },
        ...(result ? [] : [{ ...palette, id: 'colors', a11y: 'Colors' }]),
      ],
      moves: open.map((c) => {
        const k = KINDS[c];
        const n = total(c);
        const fenced = gains[c]!.fenced.length;
        return {
          to: `colors:${c}`,
          move: ['claim', c] as [string, number],
          a11y: {
            label: `Claim ${k.color} ${k.shape}`,
            thing: k.color,
            icon: 'choose' as const,
            value: n,
            about: [
              n ? `takes ${many(n)}` : 'takes no tiles',
              fenced > 0 && `${fenced} of them by fencing off`,
              counts[me] + n >= GOAL && 'wins the game',
            ],
          },
        };
      }),
    };
  },
});

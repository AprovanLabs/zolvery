import { defineMini, type Move, miniGrid, type PieceLayer } from 'zolvery';
import { EACH, g, left, open, over, ROCK, remaining, SIZE, type State, TURNS } from './rules';

const WAYS = ['up', 'right', 'down', 'left'] as const;
const HULL: PieceLayer[] = [{ d: 'M40 22V58H16Z' }, { d: 'M10 66H90L76 88H24Z' }];
const BOATS = ['sloop', 'skiff'];

export default defineMini<State>({
  scored: true,
  accent: 'sea',
  art: {
    sloop: [{ d: 'M48 10C68 20 80 38 82 58H48Z' }, ...HULL],
    skiff: [{ rect: [48, 14, 32, 44, 3] }, ...HULL],
    fish: [{ d: 'M10 50C24 12 66 12 82 42L98 28V72L82 58C66 88 24 88 10 50Z', stroke: 4 }],
    rock: [
      { d: 'M14 76L20 46L40 26L66 30L84 52L88 76Z' },
      { d: 'M40 26L46 50L66 56', paint: 'detail', stroke: 5 },
    ],
  },
  things: {
    sloop: { label: 'boat', aliases: ['ship', 'sailboat'] },
    skiff: { label: 'boat', aliases: ['ship', 'sailboat'] },
    rock: { label: 'rock', about: ['blocks boats'], aliases: ['reef', 'stone'] },
    fish: { label: 'fish' },
    water: { label: 'open water' },
    sail: { aliases: ['move', 'go', 'steer'] },
  },
  view(s, { me, myTurn, result }) {
    const { sea, boats, last } = s;
    const flip = me === 1;
    const at = (i: number) => {
      const k = flip ? g.size - 1 - i : i;
      return `row ${g.row(k) + 1}, column ${g.col(k) + 1}`;
    };
    const list = myTurn ? open(s) : [];
    const reach = new Set(list.map((c) => c.to));
    const fish = remaining(sea);
    const mine = left(s, me);

    const board = miniGrid(
      SIZE,
      SIZE,
      (i) => {
        const seat = boats.indexOf(i);
        if (seat >= 0)
          return {
            piece: { seat, art: BOATS[seat] },
            won: !!result && result.winners.includes(seat),
          };
        const v = sea[i];
        if (v === ROCK) return { piece: { art: 'rock', tone: 'dark', a11y: 'rock' } };
        const tint = reach.has(i) ? ('accent' as const) : undefined;
        if (v)
          return {
            text: String(v),
            tint,
            piece: { art: 'fish' },
            a11y: { about: [`worth ${v}`] },
          };
        return tint ? { tint, a11y: { thing: 'water', about: ['you can sail here'] } } : null;
      },
      { flip },
    );

    const news = !last
      ? ''
      : last.caught[0] + last.caught[1]
        ? `{${last.seat}} caught ${last.caught[last.seat]}, {${1 - last.seat}} caught ${last.caught[1 - last.seat]}`
        : `{${last.seat}} sailed and caught nothing`;
    return {
      prompt: result
        ? ''
        : !last
          ? myTurn
            ? 'Sail straight. Both boats move alike'
            : ''
          : myTurn && mine === 1
            ? 'Your last move'
            : news,
      a11y: {
        label: result
          ? over(s)
            ? fish
              ? 'Both boats are out of moves'
              : 'Every fish is caught'
            : 'The match ended early'
          : `${last ? `{${last.seat}} sailed to ${at(boats[last.seat])}. ` : ''}{${me}'s} boat is at ${at(boats[me])} and {${1 - me}'s} at ${at(boats[1 - me])}`,
        about: [
          !result && `{${me}} {${me}:have|has} ${mine} of ${EACH} moves left`,
          `${fish} points of fish left in the sea`,
          'the other boat sails the same way and distance',
        ],
      },
      sides: [0, 1].map((seat) => ({ seat, art: BOATS[seat] })),
      parts: [
        { ...board, a11y: 'Sea' },
        ...(result
          ? []
          : [
              {
                optional: true,
                stats: [
                  {
                    label: 'Moves left',
                    value: mine,
                    of: EACH,
                    look: 'pips' as const,
                    tone: me,
                  },
                ],
              },
            ]),
      ],
      moves: list.map((c) => {
        const way = WAYS[(c.dir + (flip ? 2 : 0)) % 4];
        const ends = s.made + 1 >= TURNS || c.gain + c.gift === fish;
        return {
          to: c.to,
          move: ['sail', c.to] as Move,
          a11y: {
            label: `Sail ${way} ${c.steps}`,
            thing: 'sail',
            icon: way,
            value: c.gain,
            about: [
              `you catch ${c.gain}`,
              c.drift === boats[1 - me]
                ? 'their boat stays put'
                : `they catch ${c.gift} and stop at ${at(c.drift)}`,
              ends && 'ends the game',
            ],
          },
        };
      }),
    };
  },
});

import {
  BINARY,
  defineMini,
  type MiniChoice,
  type MiniPlace,
  miniPlaces,
  miniRace,
  type Race,
  sumDice,
} from 'zolvery';
import { cellOf, choices, DICE, HOME, isRosette, isShared, START } from './track';

interface State extends Race {
  sides: number[][];
  last: { seat: number; from: number; to: number; captured: boolean } | null;
}

/** The cell of each step along a path, for the side at the bottom and the one on top. */
const cellFor = (low: boolean, at: number) => {
  const edge = low ? 2 : 0;
  if (at === START) return edge * 8 + 4;
  if (at === HOME) return edge * 8 + 5;
  const { along, lane } = cellOf(at);
  return (lane ? 1 : edge) * 8 + along;
};
const BOARD = miniPlaces(
  8,
  3,
  Array.from({ length: 24 }, (_, i) => [i % 8, Math.floor(i / 8)] as const),
);

const whose = (seat: number) => `{${seat}'s}`;
const square = (at: number) => (isShared(at) ? `middle square ${at - 4}` : `square ${at}`);
const kind = (at: number) => (at === 8 ? 'safe' : isRosette(at) ? 'rosette' : undefined);
const flower = (at: number) => (at === 8 ? 'safe rosette' : isRosette(at) ? 'rosette' : '');

export default defineMini<State>({
  watch: 10,
  scored: true,
  order: 1,
  accent: 'sand',
  things: {
    rosette: {
      label: 'rosette',
      about: ['gives another throw', 'flower square'],
      aliases: ['flower', 'star', 'bonus square'],
    },
    safe: {
      label: 'safe rosette',
      about: ['safe from capture', 'gives another throw'],
      aliases: ['flower', 'star', 'middle rosette', 'safe square'],
    },
    capture: {
      about: ['sends their piece back to the start'],
      aliases: ['capture', 'knock off', 'bump', 'take their piece'],
      icon: 'attack',
    },
  },
  view(s, ctx) {
    const { me } = ctx;
    const { sides, last } = s;
    const at = (seat: number, step: number) => cellFor(seat === me, step);
    const cells: MiniPlace[] = [];
    sides.forEach((side, seat) => {
      for (let step = START; step <= HOME; step++) {
        const i = at(seat, step);
        const n = side[step];
        const was = !!last && !ctx.result && last.seat === seat && last.to === step;
        if (step === START || step === HOME) {
          const where = step === START ? 'waiting' : 'home';
          cells[i] = {
            bare: true,
            last: was,
            ...(n
              ? { piece: { seat }, count: n }
              : { piece: { mark: step === START ? 'left' : 'check' }, faint: true }),
            a11y: `${whose(seat)} pieces ${where}: ${n}`,
          };
          continue;
        }
        if (isShared(step) && seat !== me && !n) continue;
        const name = isShared(step) ? `Middle square ${step - 4}` : `${whose(seat)} square ${step}`;
        const held = n ? `${whose(seat)} piece` : 'empty';
        cells[i] = {
          last: was,
          art: isRosette(step) ? 'rosette' : undefined,
          piece: n ? { seat } : undefined,
          a11y: {
            label: [name, flower(step), held].filter(Boolean).join(', '),
            thing: kind(step),
          },
        };
      }
    });

    const roll = sumDice(s.dice);
    const other = sides[1 - me];
    const small = ctx.room === 'watch';
    const items: MiniChoice[] = [];
    const moves = choices(sides, me, roll).map((from, k) => {
      const to = from + roll;
      const hit = isShared(to) && other[to] > 0;
      const what = from === START ? 'Enter a piece' : `Move the piece on ${square(from)}`;
      const where =
        to === HOME ? 'home' : `to ${square(to)}${isRosette(to) ? `, the ${flower(to)}` : ''}`;
      if (small)
        items.push({
          label: `${from === START ? 'Enter' : from} to ${to === HOME ? 'home' : to}`,
          mark: hit ? 'cross' : undefined,
          art: !hit && isRosette(to) ? 'rosette' : undefined,
        });
      return {
        to: small ? `go:${k}` : at(me, to),
        move: ['move', from] as [string, number],
        step: from,
        enters: from === START,
        ends: [at(me, from), at(me, to)] as [number, number],
        hits: hit,
        a11y: {
          label: `${what} ${where}${hit ? ' and capture' : ''}`,
          thing: hit ? 'capture' : kind(to),
          about: [
            hit && isRosette(to) && 'gives another throw',
            to === HOME && 'brings the piece home',
          ],
        },
      };
    });
    const again = last && isRosette(last.to) && last.seat === me && !s.passed.length;
    const hit = last?.captured && last.seat !== me;
    const race = miniRace(s, ctx, {
      faces: BINARY,
      most: DICE,
      moves,
      lead: again ? 'Another throw!' : hit ? `{${last.seat}} captured a piece.` : undefined,
      brief: !again && hit ? 'Captured!' : undefined,
    });
    return {
      ...race,
      parts: [
        { a11y: 'Board', track: { places: BOARD, cells } },
        ...(!small
          ? race.parts
          : items.length && ctx.myTurn
            ? [{ id: 'go', a11y: 'Moves', choices: { items, cols: 2 } }]
            : race.parts),
      ],
      a11y: {
        label: `You have ${sides[me][START]} waiting, {${1 - me}} has ${other[START]}`,
        about: ['first to bring seven pieces home wins'],
      },
    };
  },
});

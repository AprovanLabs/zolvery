import { defineMini, type MiniPart, miniGrid, type PieceArt, type PieceLayer } from 'zolvery';
import {
  COLS,
  choices,
  dirOf,
  EACH,
  FORECAST,
  growth,
  left,
  OFFER,
  OPEN,
  over,
  ROCK,
  ROWS,
  reachOf,
  type State,
} from './rules';

const WAYS = ['up', 'right', 'down', 'left'] as const;
const SLOT = ['first', 'second', 'third'];

/** An arrowhead pointing right, turned to face `way`. */
function head(x: number, way: number): PieceLayer {
  const pts = [
    [x, 22],
    [x + 18, 22],
    [x + 44, 50],
    [x + 18, 78],
    [x, 78],
    [x + 26, 50],
  ].map(
    ([a, b]) =>
      [
        [b, 100 - a],
        [a, b],
        [100 - b, a],
        [100 - a, 100 - b],
      ][way],
  );
  return { d: `M${pts.map((p) => p.join(' ')).join('L')}Z` };
}
const ARROWS: Record<string, PieceArt> = {};
WAYS.forEach((w, way) => {
  ARROWS[`${w}1`] = [head(28, way)];
  ARROWS[`${w}2`] = [head(10, way), head(46, way)];
});

const trees = (n: number) => `${n} ${n === 1 ? 'tree' : 'trees'}`;
const squares = (n: number) => `${n} ${n === 1 ? 'square' : 'squares'}`;

export default defineMini<State>({
  scored: true,
  accent: 'leaf',
  art: {
    ...ARROWS,
    tree: [
      { rect: [43, 60, 14, 32, 3] },
      { d: 'M50 8C68 8 80 22 78 36C92 44 90 72 68 72H32C10 72 8 44 22 36C20 22 32 8 50 8Z' },
    ],
    pine: [{ rect: [44, 70, 12, 22, 2] }, { d: 'M50 8L74 40H63L84 74H16L37 40H26Z' }],
    rock: [
      { d: 'M14 76L20 46L40 26L66 30L84 52L88 76Z' },
      { d: 'M40 26L46 50L66 56', paint: 'detail', stroke: 5 },
    ],
  },
  things: {
    tree: { label: 'tree', aliases: ['grove'] },
    pine: { label: 'tree', aliases: ['grove', 'pine'] },
    rock: { label: 'rock', about: ['stops seeds'], aliases: ['stone', 'boulder'] },
    gust: { aliases: ['wind', 'breeze', 'blow'] },
  },
  view(s, { me, myTurn, result }) {
    const { board, offer, forecast, last } = s;
    const flip = me === 1;
    const way = (w: number) => WAYS[(dirOf(w) + (flip ? 2 : 0)) % 4];
    const art = (w: number) => `${way(w)}${reachOf(w)}`;
    const called = (w: number) => `${way(w)} ${squares(reachOf(w))}`;
    const open = myTurn ? choices(board, me, offer) : [];
    const grows = offer.map((w) => growth(board, me, w));
    const stuck = myTurn && grows.every((n) => !n);
    const fresh = new Set(last?.flights.map(([, to]) => to));
    const winner = over(s) && result?.winners.length === 1 ? result.winners[0] : -1;
    const kind = (seat: number) => (seat ? 'pine' : 'tree');

    const meadow: MiniPart = {
      ...miniGrid(
        ROWS,
        COLS,
        (i) => {
          const v = board[i];
          if (v === OPEN) return null;
          if (v === ROCK) return { piece: { art: 'rock', tone: 'dark', a11y: 'rock' } };
          const seat = v - 1;
          return {
            piece: {
              seat,
              art: kind(seat),
              a11y: {
                about: [fresh.has(i) && !result && 'just grew', seat === winner && 'winning grove'],
              },
            },
            last: fresh.has(i) && !result,
            tint: seat === winner ? seat : undefined,
          };
        },
        { flip },
      ),
      a11y: 'Meadow',
    };

    const gusts: MiniPart = {
      id: 'gusts',
      a11y: 'Gusts',
      choices: {
        cols: 3,
        most: OFFER,
        items: offer.map((w, k) => ({
          id: `g${k}`,
          art: art(w),
          label: myTurn ? `+${grows[k]}` : `${reachOf(w)}`,
          a11y: {
            label: `Gust ${called(w)}`,
            thing: 'gust',
            about: [myTurn && !grows[k] && 'grows nothing'],
          },
        })),
      },
    };
    const coming: MiniPart = {
      id: 'next',
      a11y: 'Coming gusts, soonest first',
      optional: true,
      stats: [
        { label: 'Next', a11y: 'Coming gusts' },
        ...Array.from({ length: FORECAST }, (_, k) =>
          forecast[k] === undefined
            ? { value: '–', a11y: 'No more gusts' }
            : {
                mark: way(forecast[k]),
                value: reachOf(forecast[k]),
                a11y: `${['Next', 'Then', 'After that'][k]}, gust ${called(forecast[k])}`,
              },
        ),
      ],
    };

    const news = last
      ? `{${last.seat}} grew ${last.flights.length ? trees(last.flights.length) : 'nothing'}`
      : '';
    const mine = left(s, me);
    return {
      prompt: result
        ? ''
        : !myTurn
          ? news
          : stuck
            ? 'No gust grows a tree. Discard one'
            : !last
              ? 'Pick a gust to spread your grove'
              : mine === 1
                ? `${news}. Your last gust`
                : `${news}. ${mine} gusts left`,
      a11y: {
        label: result
          ? over(s)
            ? `Both sides have used all ${EACH} gusts`
            : 'The match ended early'
          : `${last ? `{${last.seat}} blew ${called(last.gust)}. ` : ''}{${me}} {${me}:have|has} ${mine} of ${EACH} gusts left`,
        about: [
          !result && forecast.length > 0 && `coming gusts: ${forecast.map(called).join(', then ')}`,
          'each tree sends a seed downwind to grow a new tree',
        ],
      },
      sides: [0, 1].map((seat) => ({ seat, art: kind(seat) })),
      parts: result ? [meadow] : [meadow, gusts, coming],
      moves: open.map((k) => {
        const w = offer[k];
        const twin = open.some((j) => j !== k && offer[j] === w);
        return {
          to: `gusts:g${k}`,
          move: ['blow', k] as [string, number],
          a11y: {
            label:
              `${stuck ? 'Discard' : 'Blow'} ${twin ? `the ${SLOT[k]} gust` : ''} ${called(w)}`.replace(
                '  ',
                ' ',
              ),
            thing: 'gust',
            icon: way(w),
            value: grows[k],
            about: [grows[k] ? `grows ${trees(grows[k])}` : 'grows nothing'],
          },
        };
      }),
    };
  },
});

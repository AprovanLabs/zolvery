import {
  BINARY,
  countLots,
  defineMini,
  type MiniChoice,
  type MiniDice,
  type MiniMark,
  type MiniPlace,
  miniChain,
  miniPlaces,
  miniRace,
  type PieceArt,
  type Race,
} from 'zolvery';
import {
  advance,
  COLS,
  cellOf,
  choices,
  DICE,
  GOAL,
  home,
  LOTUS,
  landing,
  OFF,
  type Path,
  paired,
  ROWS,
  SQUARES,
  sinks,
  WATER,
} from './path';

interface Last {
  seat: number;
  from: number;
  to: number;
  end: number;
  hit: number;
}

interface State extends Race {
  path: Path;
  last: Last | null;
  moves: number;
}

const STOPS = Array.from({ length: OFF + 1 }, (_, i) => i);
const BOARD = miniPlaces(
  COLS,
  ROWS,
  STOPS.map((i) => [cellOf(i) % COLS, Math.floor(cellOf(i) / COLS)] as const),
);
const LINKS = miniChain(STOPS);

const way = (i: number): MiniMark => {
  const d = cellOf(i + 1) - cellOf(i);
  return d === 1 ? 'right' : d === -1 ? 'left' : 'up';
};
const wave = (y: number) => ({
  d: `M10 ${y}Q20 ${y - 12} 30 ${y}Q40 ${y + 12} 50 ${y}Q60 ${y - 12} 70 ${y}Q80 ${y + 12} 90 ${y}`,
  stroke: 9,
});
const ART: Record<string, PieceArt> = { waves: [wave(28), wave(50), wave(72)] };

const sq = (i: number) => i + 1;
const kind = (i: number) => (i === WATER ? 'water' : i === LOTUS ? 'lotus' : undefined);

function news(l: Last | null): string {
  if (!l) return '';
  const who = `{${l.seat}}`;
  if (l.to === WATER) return `${who} fell in the water.`;
  if (l.to === OFF) return `${who} brought a piece home.`;
  if (l.hit < 0) return '';
  return sinks(l.to) ? `${who} knocked a piece in the water.` : `${who} swapped places.`;
}

export default defineMini<State>({
  scored: true,
  accent: 'sky',
  art: ART,
  things: {
    water: {
      label: 'water',
      about: ['sends a piece back to the lotus'],
      aliases: ['river', 'waves', 'splash', 'water square'],
    },
    lotus: {
      label: 'lotus',
      about: ['where pieces return from the water'],
      aliases: ['flower', 'lotus square'],
    },
    finish: { label: 'finish', aliases: ['home', 'goal', 'end'] },
    swap: {
      about: ['gives another throw'],
      aliases: ['swap', 'trade places', 'switch', 'hit'],
      icon: 'swap',
    },
    sink: {
      about: ['gives another throw'],
      aliases: ['sink', 'drown', 'knock in the water', 'push in'],
      icon: 'attack',
    },
  },
  view(s, ctx) {
    const { path, last } = s;
    const { me } = ctx;
    const by = countLots(s.dice);
    const open = ctx.myTurn ? choices(path, me, by) : [];
    const ends = open.map((from) => landing(path, me, from, by));
    const live = !!last && !ctx.result;

    const cells = STOPS.map((i): MiniPlace => {
      const was = live && last.end === i;
      if (i === OFF)
        return {
          last: was,
          won: !!ctx.result && last?.to === OFF,
          piece: last?.to === OFF && !ends.includes(OFF) ? { seat: last.seat } : { mark: 'flag' },
          a11y: { label: 'Finish', thing: 'finish' },
        };
      const seat = path[i];
      const safe = paired(path, i);
      const k = kind(i);
      if (seat < 0 && !k)
        return ends.includes(i)
          ? { a11y: `Square ${sq(i)}` }
          : { piece: { mark: way(i) }, faint: true, a11y: `Square ${sq(i)}` };
      return {
        last: was,
        tint: i === WATER ? 'accent' : safe ? seat : undefined,
        piece:
          seat >= 0
            ? { seat }
            : i === WATER
              ? { art: 'waves', tone: 'dark' }
              : i === LOTUS
                ? { mark: 'flower' }
                : undefined,
        faint: seat < 0 && i !== WATER,
        a11y: {
          label: [`Square ${sq(i)}`, k, seat >= 0 ? `{${seat}'s} piece` : !k && 'empty']
            .filter(Boolean)
            .join(', '),
          thing: k,
          about: [safe && 'safe beside a partner'],
        },
      };
    });

    const small = ctx.room === 'watch';
    const items: MiniChoice[] = [];
    const moves = open.map((from, n) => {
      const to = ends[n];
      const after = path.slice();
      const hit = advance(after, from, to);
      const back = after.findIndex(
        (x, i) => i < SQUARES && x !== path[i] && i !== from && i !== to,
      );
      const shared = ends.indexOf(to) !== ends.lastIndexOf(to);
      const wins = to === OFF && home(after, me) >= GOAL;
      if (small)
        items.push({
          label: `${sq(from)} to ${to === OFF ? 'home' : sq(to)}`,
          mark: hit ? 'cross' : to === OFF ? 'flag' : to === WATER ? 'down' : undefined,
        });
      const a = sq(from);
      const b = sq(to);
      const go = `Move piece on ${a} to ${to === LOTUS ? 'the lotus' : b}`;
      return {
        to: small ? `go:${n}` : shared ? from : to,
        move: ['move', from] as [string, number],
        step: from,
        hits: hit,
        a11y: {
          label:
            to === OFF
              ? `Bring piece on ${a} home`
              : to === WATER
                ? `Move piece on ${a} into the water`
                : hit
                  ? sinks(to)
                    ? `Sink the piece on ${b}`
                    : `Swap piece on ${a} with ${b}`
                  : go,
          thing: to === OFF ? 'finish' : hit ? (sinks(to) ? 'sink' : 'swap') : kind(to),
          icon: to === OFF ? ('score' as const) : undefined,
          about: [
            wins ? 'wins the game' : to === OFF && 'brings a piece home',
            to === WATER && `falls back to square ${sq(back)}`,
            hit &&
              (sinks(to)
                ? `their piece falls back to square ${sq(back)}`
                : `their piece goes back to square ${a}`),
            to !== OFF && to !== WATER && paired(after, to) && 'safe beside a partner',
            paired(path, from) && 'leaves its partner',
          ],
        },
      };
    });

    const told = news(last);
    const again = !!last && last.hit >= 0 && last.seat === me && !s.passed.length;
    const race = miniRace(s, ctx, {
      faces: BINARY,
      most: DICE,
      total: countLots,
      moves,
      lead: again ? `${sinks(last.to) ? 'Splash!' : 'Swap!'} Another throw.` : told,
    });
    const dice = race.parts.map((p) => ({
      a11y: 'Sticks',
      dice: { ...(p as { dice: MiniDice }).dice, look: 'sticks' as const },
    }));
    const front = (seat: number) => path.slice(0, SQUARES).lastIndexOf(seat);
    return {
      ...race,
      prompt: ctx.result ? undefined : race.prompt || told,
      parts: small
        ? items.length
          ? [{ id: 'go', a11y: 'Moves', choices: { items, cols: 1 } }]
          : dice
        : [{ a11y: 'Path', track: { places: BOARD, cells, links: LINKS, upright: true } }, ...dice],
      a11y: {
        label:
          `${told} Your leader is on square ${sq(front(me))}, theirs on ${sq(front(1 - me))}.`.trim(),
        about: [!ctx.result && `first to bring ${GOAL} pieces home wins`],
      },
    };
  },
});

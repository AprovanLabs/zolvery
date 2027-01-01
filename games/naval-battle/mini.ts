import {
  defineMini,
  type MiniCell,
  type MiniMove,
  type MiniPart,
  type Move,
  miniGrid,
} from 'zolvery';
import {
  chart,
  FLEET,
  type Fleet,
  HIT,
  hull,
  MISS,
  marks,
  SIZE,
  SUNK,
  sea,
  sunkIn,
  UNKNOWN,
  type Waters,
} from './fleet';

interface Shot {
  by: number;
  at: number;
  hit: boolean;
  sank: number | null;
}
interface Seen {
  waters: Waters[];
  turn: number;
  last: Shot | null;
}

const name = (c: number) => sea.name(c).toUpperCase();
const ship = (i: number) => FLEET[i].name.toLowerCase();
const afloat = (w: Waters) => sunkIn(w).filter((x) => !x).length;
const span = (f: Fleet[number], i: number) => {
  const cells = hull(f, FLEET[i].length);
  return `${name(cells[0])} to ${name(cells[cells.length - 1])}`;
};

const told = (s: Shot) =>
  s.sank !== null
    ? `{${s.by}} sank the ${ship(s.sank)} at ${name(s.at)}`
    : s.hit
      ? `{${s.by}} hit a ship at ${name(s.at)}`
      : `{${s.by}} missed at ${name(s.at)}`;
const brief = (s: Shot) =>
  s.sank !== null
    ? `{${s.by}} sank ${ship(s.sank)}`
    : `{${s.by}} ${s.hit ? 'hit' : 'missed'} ${name(s.at)}`;

/** The latest shot fired into `w`. */
function latest(w: Waters, by: number): Shot | null {
  const at = w.shots[w.shots.length - 1];
  if (at === undefined) return null;
  const i = chart(w.ships)[at];
  const sank = i >= 0 && sunkIn(w)[i] ? i : null;
  return { by, at, hit: w.hits.includes(at), sank };
}

function waters(
  w: Waters,
  seat: number,
  id: string,
  label: string,
  host = new Map<number, number>(),
): MiniPart {
  const m = marks(w);
  const map = chart(w.ships);
  return {
    id,
    a11y: label,
    ...miniGrid(
      SIZE,
      SIZE,
      (c): MiniCell => {
        const i = map[c];
        const what =
          m[c] === SUNK
            ? `sunk ${ship(i)}`
            : m[c] === HIT
              ? i >= 0
                ? `${ship(i)} hit`
                : 'hit'
              : m[c] === MISS
                ? 'miss'
                : i >= 0
                  ? ship(i)
                  : 'open water';
        const cell: MiniCell = { a11y: `${name(c)}, ${what}` };
        if (m[c] === MISS) cell.piece = { mark: 'dot', a11y: { thing: 'miss' } };
        else if (m[c] === HIT) {
          cell.tint = 'bad';
          cell.piece = { mark: 'cross', a11y: { thing: 'hit' } };
        } else if (m[c] === SUNK) cell.tint = 'dark';
        else if (i >= 0) cell.tint = seat;
        else if (host.has(c) || host.has(c + 1)) {
          cell.tint = 'quiet';
          cell.a11y = {
            label: `${name(c)}, ${what}`,
            about: ['shares a tap with the cell beside it'],
          };
          if (!host.has(c)) cell.piece = { mark: 'plus', tone: 'light' };
        }
        return cell;
      },
      {
        look: 'framed',
        regions: map.map((v, c) =>
          host.has(c) ? host.get(c)! + 10 : host.has(c + 1) ? c + 10 : v,
        ),
      },
    ),
  };
}

const left = (w: Waters) =>
  FLEET.flatMap((f, i) => (sunkIn(w)[i] ? [] : [`${ship(i)} ${f.length}`])).join(', ') || 'none';

/** A picture holds 100 places to tap, and the bar takes up to three. */
const MOST = 97;

/** While there are too many open cells, the last few share a tap with the cell beside them. */
function shared(m: number[]): Map<number, number> {
  const open = sea.cells.filter((c) => m[c] === UNKNOWN);
  const host = new Map<number, number>();
  const used = new Set<number>();
  for (let c = sea.size - 1; c > 0 && host.size < open.length - MOST; c--) {
    const h = c - 1;
    if (!sea.col(c) || m[c] !== UNKNOWN || m[h] !== UNKNOWN || used.has(c)) continue;
    host.set(c, h);
    used.add(h);
  }
  return host;
}

function shots(m: number[], host: Map<number, number>): MiniMove[] {
  const hosts = new Set(host.values());
  return sea.cells
    .filter((c) => m[c] === UNKNOWN)
    .map((c) => ({
      to: host.get(c) ?? c,
      move: ['fire', c] as Move,
      label: host.has(c) ? 'Right square' : hosts.has(c) ? 'Left square' : undefined,
      a11y: {
        label: `Fire at ${name(c)}`,
        thing: 'fire',
        about: [sea.neighbors(c).some((j) => m[j] === HIT) && 'next to a hit'],
      },
    }));
}

export default defineMini<Seen>({
  accent: 'sea',
  lines: 0,
  things: {
    miss: { about: ['water'], aliases: ['splash'] },
    hit: { about: ['part of a ship still afloat'], aliases: ['strike'] },
    fire: { icon: 'attack', aliases: ['shoot', 'attack', 'target'] },
    sail: { icon: 'yes', aliases: ['ready', 'deploy', 'start'] },
  },
  view({ waters: all, last }, { me, myTurn, result, watching }) {
    const them = 1 - me;
    const [mine, theirs] = [all[me], all[them]];
    const placing = !all.every((w) => w.ready);
    const scores = all.map(afloat);
    const base = {
      scores: placing ? undefined : scores,
      unit: 'ships left',
      sides: [{ seat: 0 }, { seat: 1 }],
      private: !watching && !result,
    };
    const fleets = [`their ships: ${left(theirs)}`, `your ships: ${left(mine)}`];

    if (watching || result) {
      const shown = watching ? (last ? 1 - last.by : 0) : them;
      return {
        ...base,
        prompt: placing && !result ? 'Placing fleets' : '',
        a11y: {
          label: last ? told(last) : placing ? 'The fleets are being placed' : 'No shots fired yet',
          about: [0, 1].map((k) => `{${k}'s} ships: ${left(all[k])}`),
        },
        parts: [waters(all[shown], shown, 'sea', `{${shown}'s} waters`)],
      };
    }

    if (placing) {
      const fleet = mine.ships as Fleet;
      const parts = [waters(mine, me, 'sea', 'Your fleet')];
      if (!myTurn)
        return {
          ...base,
          prompt: 'Fleet ready',
          a11y: `Your fleet is ready. Waiting for {${them}} to place theirs`,
          parts,
        };
      const spots = (f: Fleet) => f.map((b, i) => `${ship(i)} ${span(b, i)}`);
      const moves: MiniMove[] = [
        {
          to: 'sail:sail',
          move: ['deploy', fleet],
          a11y: { label: 'Sail with this fleet', thing: 'sail', about: spots(fleet) },
        },
      ];
      return {
        ...base,
        prompt: 'Your fleet',
        a11y: {
          label: 'Your fleet is placed and hidden from your opponent. Sail when ready',
          about: spots(fleet),
        },
        parts: [
          ...parts,
          {
            id: 'sail',
            choices: {
              items: [{ id: 'sail', label: 'Ready', main: true }],
            },
          },
        ],
        moves,
      };
    }

    const m = marks(theirs);
    const host = myTurn ? shared(m) : new Map<number, number>();
    const ours = latest(theirs, me);
    const hurt = latest(mine, them);
    const open = m.filter((x) => x === HIT).length;
    const damaged = mine.ships.flatMap((b, i) => {
      if (!b || sunkIn(mine)[i]) return [];
      const n = hull(b, FLEET[i].length).filter((c) => mine.hits.includes(c)).length;
      return n ? [`${ship(i)} ${n}/${FLEET[i].length}`] : [];
    });
    const news = [ours, hurt]
      .filter((x): x is Shot => !!x)
      .sort((a) => (a.by === last?.by ? 1 : -1))
      .map(told)
      .join('. ');
    return {
      ...base,
      prompt: last ? brief(last) : myTurn ? 'Pick a target' : '',
      a11y: {
        label: news || 'Both fleets are hidden. No shots fired yet',
        about: [
          ...fleets,
          open > 0 && `${open} of your hits ${open === 1 ? 'is' : 'are'} on ships not yet sunk`,
          damaged.length > 0 && `your damage: ${damaged.join(', ')}`,
        ],
      },
      parts: [waters(theirs, them, 'sea', 'Enemy waters', host)],
      moves: myTurn ? shots(m, host) : [],
    };
  },
});

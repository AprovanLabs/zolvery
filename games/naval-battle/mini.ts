import {
  defineMini,
  type MiniCell,
  type MiniMove,
  type MiniPart,
  type Move,
  miniGrid,
} from 'zolvery';
import {
  type Berth,
  berths,
  chart,
  checkFleet,
  clamp,
  clear,
  FLEET,
  type Fleet,
  HIT,
  hull,
  MISS,
  marks,
  nearest,
  randomFleet,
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

function waters(w: Waters, seat: number, id: string, label: string): MiniPart {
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

        return cell;
      },
      { look: 'framed', regions: map },
    ),
  };
}

const left = (w: Waters) =>
  FLEET.flatMap((f, i) => (sunkIn(w)[i] ? [] : [`${ship(i)} ${f.length}`])).join(', ') || 'none';

function shots(m: number[]): MiniMove[] {
  return sea.cells
    .filter((c) => m[c] === UNKNOWN)
    .map((c) => ({
      to: c,
      move: ['fire', c] as Move,
      a11y: {
        label: `Fire at ${name(c)}`,
        thing: 'fire',
        about: [sea.neighbors(c).some((j) => m[j] === HIT) && 'next to a hit'],
      },
    }));
}

/** Ties a draft to the fleet dealt, as the full game does. */
const keyOf = (f: Fleet) => f.map((b) => `${b.at}${b.down ? 'd' : 'a'}`).join('.');
const put = (f: Fleet, i: number, b: Berth): Fleet => f.map((o, j) => (j === i ? b : o));

/** Picks worked out from a fleet, since mini views have no dice. */
function dice(f: Fleet) {
  let x = 2166136261;
  for (const ch of keyOf(f)) x = Math.imul(x ^ ch.charCodeAt(0), 16777619);
  return {
    pick<T>(items: readonly T[]): T {
      x = (Math.imul(x, 1103515245) + 12345) | 0;
      return items[((x >>> 8) & 0xffff) % items.length];
    },
  };
}

/** Ship `i` turned where it lies, as the full game turns it. */
function turned(f: Fleet, i: number): Berth | null {
  const want = { at: f[i].at, down: !f[i].down };
  const b = nearest(f, i, want);
  return b && sea.distance(b.at, clamp(want, FLEET[i].length).at) <= 2 ? b : null;
}

/** An open berth for ship `i` away from where it lies. */
function elsewhere(f: Fleet, i: number): Berth | null {
  const open = berths(FLEET[i].length).filter(
    (b) => b.down === f[i].down && sea.distance(b.at, f[i].at) >= 3 && clear(f, i, b),
  );
  return open.length ? dice(f).pick(open) : null;
}

export default defineMini<Seen>({
  accent: 'sea',
  lines: 0,
  things: {
    miss: { about: ['water'], aliases: ['splash'] },
    hit: { about: ['part of a ship still afloat'], aliases: ['strike'] },
    fire: { icon: 'attack', aliases: ['shoot', 'attack', 'target'] },
    sail: { icon: 'yes', aliases: ['ready', 'deploy', 'start'] },
    shuffle: {
      icon: 'roll',
      aliases: ['shuffle my ships', 'randomize', 'mix them up', 'new fleet'],
    },
    turn: { icon: 'swap', aliases: ['rotate'] },
  },
  view({ waters: all, last }, { me, myTurn, result, watching, room, draft }) {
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
      const dealt = mine.ships as Fleet;
      const kept = myTurn && draft ? checkFleet(draft) : '';
      const fleet = typeof kept === 'string' ? dealt : kept;
      const parts = [waters({ ...mine, ships: fleet }, me, 'sea', 'Your fleet')];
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
        {
          to: 'sail:shuffle',
          draft: randomFleet(dice(fleet)),
          a11y: { label: 'Shuffle the fleet', thing: 'shuffle' },
        },
      ];
      // The cells are too small to tap beside the buttons, so single ships move from the menu.
      if (room !== 'watch') {
        const aside = { to: 'menu', ask: 'Choose a ship to move' };
        fleet.forEach((_, i) => {
          const t = turned(fleet, i);
          if (t)
            moves.push({
              ...aside,
              label: `Turn ${FLEET[i].name}`,
              draft: put(fleet, i, t),
              a11y: {
                label: `Turn the ${ship(i)}`,
                thing: 'turn',
                aliases: [`rotate the ${ship(i)}`],
                about: [`will lie ${t.down ? 'down' : 'across'}, ${span(t, i)}`],
              },
            });
        });
        fleet.forEach((_, i) => {
          const b = elsewhere(fleet, i);
          if (b)
            moves.push({
              ...aside,
              label: `Move ${FLEET[i].name} to ${span(b, i)}`,
              draft: put(fleet, i, b),
              a11y: {
                label: `Move the ${ship(i)} to ${span(b, i)}`,
                icon: 'move',
                aliases: [`move the ${ship(i)}`, `shift the ${ship(i)}`],
              },
            });
        });
      }
      return {
        ...base,
        draft: { name: 'fleet', key: keyOf(dealt) },
        prompt: 'Your fleet',
        a11y: {
          label:
            'Your fleet is placed and hidden from your opponent. Shuffle or move ships, or sail when ready',
          about: spots(fleet),
        },
        parts: [
          ...parts,
          {
            id: 'sail',
            choices: {
              items: [
                { id: 'shuffle', label: 'Shuffle' },
                { id: 'sail', label: 'Ready', main: true },
              ],
            },
          },
        ],
        moves,
      };
    }

    const m = marks(theirs);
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
      parts: [waters(theirs, them, 'sea', 'Enemy waters')],
      moves: myTurn ? shots(m) : [],
    };
  },
});

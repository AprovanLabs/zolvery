import {
  defineMini,
  type MiniChoice,
  type MiniDice,
  type MiniPlace,
  type MiniTone,
  miniRace,
  type PieceArt,
  type Places,
  type Race,
} from 'zolvery';
import { type Fork, stopsOf } from './forks';
import {
  arrived,
  type Choice,
  choices,
  holder,
  INN,
  MUD,
  readValley,
  type Sides,
  START,
  type Valley,
} from './valley';

interface Last {
  seat: number;
  from: number;
  to: number;
  hit: number;
}

interface State extends Race {
  forks: Fork[];
  sides: Sides;
  last: Last | null;
  moves: number;
}

type Spot = [number, number];
const SPAN = 9;
const RISE = 2;

/** Picks `n` of `slots`, spread evenly. */
const pick = (slots: Spot[], n: number): Spot[] =>
  Array.from({ length: n }, (_, i) => slots[Math.floor(((i + 0.5) * slots.length) / n)]);

const OUTER: Spot[] = [...Array.from({ length: SPAN }, (_, i): Spot => [i + 1, 0]), [SPAN, 1]];
const INNER: Spot[] = Array.from({ length: SPAN - 1 }, (_, i): Spot => [i + 1, 1]);

/** Lays the forks out as switchbacks, the long road around the outside of each. */
function lay(v: Valley) {
  const rows = v.forks.length * RISE;
  const at: Spot[] = [];
  const bends: Spot[] = [];
  const links: [number, number][] = [];
  const legs: string[] = [];
  const spot = (k: number, [u, w]: Spot): Spot => [
    (k % 2 ? SPAN - u : u) + 0.5,
    Math.round((rows - k * RISE - w + 0.5) * 100) / 100,
  ];
  v.forks.forEach((_, k) => {
    for (const short of [false, true]) {
      const way = stopsOf(v, v.forks, k, short);
      const n = way.length - 2;
      const all: Spot[] = [[0, 0], ...pick(short ? INNER : OUTER, n), [SPAN, RISE]];
      way.forEach((stop, i) => {
        at[stop] = spot(k, all[i]);
      });
      for (let i = 0; i <= n; i++) {
        const leg = `${way[i]}-${way[i + 1]}`;
        // The long road turns its corner instead of cutting across it.
        if (!short && all[i][0] < SPAN && all[i + 1][1] > 0) {
          const c = v.end + 1 + bends.length;
          bends.push(spot(k, [SPAN, 0]));
          links.push([way[i], c], [c, way[i + 1]]);
          legs.push(leg, leg);
        } else {
          links.push([way[i], way[i + 1]]);
          legs.push(leg);
        }
      }
    }
  });
  const places: Places = { width: SPAN + 1, height: rows + 1, at, bends };
  return { places, links, legs };
}

const ART: Record<string, PieceArt> = {
  inn: [{ d: 'M50 22L80 50H72V80H28V50H20Z' }, { rect: [44, 60, 12, 20, 2], paint: 'detail' }],
  mud: [
    {
      d: 'M20 56C18 46 30 42 37 45C41 33 59 33 63 45C72 41 84 49 80 59C78 68 65 70 50 70C35 70 22 68 20 56Z',
    },
  ],
};

const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
const kindOf = (v: Valley, at: number) =>
  at === v.end ? 'top' : v.kind[at] === INN ? 'inn' : v.kind[at] === MUD ? 'mud' : undefined;

function nameOf(v: Valley, at: number): string {
  if (at === START) return 'the start';
  if (at === v.end) return 'the top';
  if (!v.way[at]) return `fork ${v.fork[at] + 1}`;
  return `${v.way[at] === 1 ? 'long road' : 'shortcut'} ${v.fork[at] + 1}, stop ${v.index[at] + 1}`;
}

const lengthOf = (v: Valley, at: number) =>
  (v.way[at] === 1 ? v.forks[v.fork[at]].long : v.forks[v.fork[at]].short).length;

/** The ways a walk takes at each fork it passes. */
function waysOf(v: Valley, c: Choice): string[] {
  const out: string[] = [];
  let prev = c.from;
  for (const s of c.path) {
    if (v.next[prev].length > 1) out.push(v.way[s] === 1 ? 'long road' : 'shortcut');
    prev = s;
  }
  return out;
}

export default defineMini<State>({
  scored: true,
  accent: 'leaf',
  lines: 0,
  art: ART,
  things: {
    traveler: { label: 'traveler', aliases: ['piece', 'walker', 'hiker'] },
    inn: {
      label: 'inn',
      about: ['gives another roll'],
      aliases: ['house', 'tavern', 'rest stop'],
    },
    mud: {
      label: 'mud',
      about: ["can't land here"],
      aliases: ['bog', 'puddle', 'swamp'],
    },
    top: { label: 'top', aliases: ['summit', 'finish', 'home', 'goal'] },
    long: { aliases: ['long way', 'long road', 'outer road'] },
    short: { aliases: ['shortcut', 'short way', 'short road'] },
    bump: {
      about: ['sends their traveler back to the start'],
      aliases: ['send back', 'bump', 'knock off', 'capture'],
      icon: 'attack',
    },
  },
  view(s, ctx) {
    const { sides, last } = s;
    const { me } = ctx;
    const v = readValley(s.forks);
    const by = s.dice[0] ?? 0;
    const open = ctx.myTurn && by ? choices(v, sides, me, by) : [];
    const ends = new Set(open.map((c) => c.to));
    const stuck = new Set<number>();
    if (ctx.myTurn && by)
      for (const from of sides[me])
        for (const w of v.walks[from][by] ?? []) if (v.kind[w.to] === MUD) stuck.add(w.to);

    const map = lay(v);

    const waiting = sides.map((side) => side.filter((at) => at === START).length);
    const cells = v.next.map((_, at): MiniPlace => {
      const was = !!last && !ctx.result && last.to === at;
      if (at === START) {
        const who = waiting[me] ? me : waiting.findIndex((n) => n > 0);
        const all = waiting.reduce((a, b) => a + b, 0);
        return {
          tint: 'accent',
          piece: who >= 0 ? { seat: who } : undefined,
          count: all,
          a11y: {
            label: all ? `Start, ${all} waiting` : 'Start',
            about: waiting.map((n, seat) => n > 0 && `{${seat}} {${seat}:have|has} ${n} here`),
          },
        };
      }
      if (at === v.end)
        return {
          tint: 'accent',
          last: was,
          won: !!ctx.result,
          piece: last?.to === at && !ends.has(at) ? { seat: last.seat } : { mark: 'flag' },
          a11y: { label: 'Top', thing: 'top' },
        };
      const who = holder(v, sides, at);
      const k = kindOf(v, at);
      return {
        last: was,
        tint:
          k === 'mud'
            ? stuck.has(at)
              ? 'bad'
              : undefined
            : k === 'inn' && ends.has(at)
              ? 'hold'
              : !v.way[at]
                ? 'accent'
                : undefined,
        piece:
          who >= 0
            ? { seat: who }
            : k
              ? { art: k, tone: k === 'mud' ? 'dark' : 'light' }
              : undefined,
        a11y: {
          label: [cap(nameOf(v, at)), k, who >= 0 && `{${who}'s} traveler`]
            .filter(Boolean)
            .join(', '),
          thing: k,
          about: [stuck.has(at) && 'blocks this roll'],
        },
      };
    });

    // Roads taken by the moves on offer, or by the last move, stand out.
    const lit = new Map<string, MiniTone>();
    const light = (from: number, path: number[], tone: MiniTone) => {
      let prev = from;
      for (const p of path) {
        lit.set(`${prev}-${p}`, tone);
        prev = p;
      }
    };
    if (open.length) for (const c of open) light(c.from, c.path, me);
    else if (last && !ctx.result)
      light(
        last.from,
        v.walks[last.from].flat().find((w) => w.to === last.to)?.path ?? [],
        last.seat,
      );

    const small = ctx.room === 'watch';
    const items: MiniChoice[] = [];
    const two = new Set(open.map((c) => c.from)).size > 1;
    const front = open.reduce((a, c) => (v.cost[c.from] < v.cost[a] ? c.from : a), open[0]?.from);
    const moves = open.map((c, i) => {
      const hit = holder(v, sides, c.to);
      const k = kindOf(v, c.to);
      const ways = waysOf(v, c);
      const twins = open.filter((o) => o.from === c.from);
      const shared = open.filter((o) => o.to === c.to).length > 1;
      const via = twins.length > 1 && ways.length ? ways.join(' then ') : '';
      const which = c.from === front ? 'front' : 'back';
      const who = two ? `${which} traveler` : 'traveler';
      const road = v.way[c.to] === 1 ? 'long road' : 'shortcut';
      const dest =
        c.to === v.end
          ? 'the top'
          : !v.way[c.to]
            ? nameOf(v, c.to)
            : k === 'inn'
              ? `the inn on ${road} ${v.fork[c.to] + 1}`
              : `${road} ${v.fork[c.to] + 1}`;
      // Name the way only when the stop reached doesn't already say it.
      const by = via && (ways.length > 1 || !v.way[c.to]) ? ` by the ${via}` : '';
      const label =
        c.to === v.end
          ? `Bring ${who} to the top`
          : hit >= 0
            ? `Bump {${hit}} on ${dest} with ${who}${by}`
            : `Move ${who} to ${dest}${by}`;
      const wins = c.to === v.end && arrived(v, sides[me]) === sides[me].length - 1;
      if (small)
        items.push({
          label: [two ? cap(which) : '', via ? cap(via.replace(' road', '')) : two ? '' : 'Move']
            .filter(Boolean)
            .join(': '),
          mark: hit >= 0 ? 'cross' : c.to === v.end ? 'flag' : k === 'inn' ? 'star' : undefined,
        });
      return {
        to: small ? `go:${i}` : c.to,
        ...(shared && !small ? { label: `Move the ${which} traveler` } : {}),
        move: ['move', { from: c.from, to: c.to }] as [string, { from: number; to: number }],
        step: -v.cost[c.from],
        hits: hit >= 0,
        a11y: {
          label,
          thing:
            hit >= 0 ? 'bump' : (k ?? (c.way === 1 ? 'long' : c.way === 2 ? 'short' : undefined)),
          icon: c.to === v.end ? ('score' as const) : undefined,
          about: [
            hit >= 0 && k === 'inn' && 'inn gives another roll',
            c.to === v.end && (wins ? 'wins the game' : 'this traveler finishes'),
            c.to !== v.end &&
              v.way[c.to] > 0 &&
              `stop ${v.index[c.to] + 1} of ${lengthOf(v, c.to)}`,
          ],
        },
      };
    });

    const told = !last
      ? ''
      : last.hit >= 0
        ? `{${last.seat}} sent {${last.hit}'s} traveler back.`
        : last.to === v.end
          ? `{${last.seat}} reached the top.`
          : '';
    const again = !!last && last.seat === me && v.kind[last.to] === INN && !s.passed.length;
    const race = miniRace(s, ctx, {
      most: 1,
      moves,
      lead: again
        ? 'Extra roll.'
        : last?.hit === me
          ? 'Sent back!'
          : last?.hit !== undefined && last.hit >= 0
            ? 'Bumped!'
            : '',
    });
    const dice = race.parts.map((p) => ({
      optional: sides.length > 2,
      dice: { ...(p as { dice: MiniDice }).dice, total: false },
    }));
    const where = (at: number) => nameOf(v, at);
    const mine = sides[me];
    return {
      ...race,
      prompt: ctx.result
        ? undefined
        : race.prompt
          ? race.prompt.replace('Move a piece', 'Move')
          : told,
      parts: small
        ? items.length
          ? [{ id: 'go', a11y: 'Moves', choices: { items, cols: 1 } }]
          : dice
        : [
            {
              a11y: 'Valley',
              track: {
                places: map.places,
                cells,
                links: map.links,
                drawn: map.legs.map((leg) => lit.get(leg) ?? null),
                look: 'dots',
                upright: true,
              },
            },
            ...dice,
          ],
      a11y: {
        label:
          `${told} ${mine[0] === mine[1] ? `Both your travelers are at ${where(mine[0])}` : `Your travelers are at ${where(mine[0])} and ${where(mine[1])}`}.`.trim(),
        about: [
          stuck.size > 0 && 'mud blocks one way this roll',
          !ctx.result && 'first to bring both travelers to the top wins',
        ],
      },
    };
  },
});

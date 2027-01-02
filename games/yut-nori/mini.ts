import {
  BINARY,
  defineMini,
  type MiniChoice,
  type MiniDice,
  type MiniPlace,
  miniRace,
  type Places,
  type Race,
} from 'zolvery';
import {
  CENTER,
  choices,
  earnsThrow,
  GATE,
  HOME,
  holder,
  isBig,
  landing,
  NAMES,
  route,
  START,
  STICKS,
  spotOf,
  stepsOf,
  turnsOff,
} from './track';

interface Last {
  seat: number;
  from: number;
  to: number;
  steps: number;
  moved: number;
  hit: number;
  taken: number;
}

interface State extends Race {
  pieces: number;
  sides: number[][];
  last: Last | null;
}

// Places 0-28 are stations 1-29, 29 is home, and each seat's waiting pieces follow.
const place = (at: number) => at - 1;
const bench = (k: number) => HOME + k;

const LINKS: [number, number][] = [];
for (let at = 1; at < HOME; at++) {
  LINKS.push([place(at), place(turnsOff(at) ? at + 1 : route(at, 1)[0])]);
  if (turnsOff(at)) LINKS.push([place(at), place(route(at, 1)[0])]);
}

// Diagonal stations sit a little inward, so each keeps a full tap area.
const INWARD = [0, 1, 1.75, 2.5, 3.25, 4, 5];
const spread = (v: number) => INWARD[Math.round(v * 1.2)];

/** Waiting pieces stand in a column beside the board, the player's at the bottom. */
function board(seats: number): Places {
  const at: [number, number][] = [];
  for (let i = 1; i < HOME; i++) {
    const [x, y] = spotOf(i);
    at.push(i > GATE ? [spread(x) + 1.7, spread(y) + 0.5] : [x + 1.7, y + 0.5]);
  }
  at.push([7.9, 5.5]);
  for (let k = 0; k < seats; k++) at.push([0.5, 5.5 - k * 1.3]);
  return { width: 8.4, height: 6, at };
}

const NAMED: Record<number, string> = {
  5: 'first corner',
  10: 'far corner',
  15: 'last corner',
  [GATE]: 'starting corner',
  [CENTER]: 'center',
  [HOME]: 'home',
};
const nameOf = (at: number) => NAMED[at] ?? (at > GATE ? `shortcut ${at - GATE}` : `station ${at}`);
const the = (at: number) => (NAMED[at] && at !== HOME ? `the ${NAMED[at]}` : nameOf(at));
const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
const count = (n: number) => (n === 1 ? 'a piece' : `${n} pieces`);
const kind = (at: number) =>
  turnsOff(at) ? 'turn' : at > GATE && at < HOME ? 'shortcut' : undefined;

/** Steps still to go from a station. */
function left(at: number): number {
  let n = 0;
  let here = at;
  while (here !== HOME) {
    here = route(here, 1)[0];
    n++;
  }
  return n;
}

const taken = (seat: number, n: number) => `{${seat}'s} ${n === 1 ? 'piece' : `${n} pieces`}`;

function news(l: Last | null): string {
  if (!l) return '';
  if (l.taken) return `{${l.seat}} captured ${taken(l.hit, l.taken)}.`;
  if (l.to === HOME) return `{${l.seat}} brought ${count(l.moved)} home.`;
  return '';
}

export default defineMini<State>({
  scored: true,
  accent: 'sand',
  things: {
    turn: {
      label: 'shortcut entrance',
      about: ['the next move from here takes the shortcut'],
      aliases: ['shortcut', 'big circle', 'cut across'],
    },
    shortcut: { label: 'shortcut', aliases: ['diagonal', 'inside'] },
    capture: {
      about: ['sends them back to the start', 'gives another throw'],
      aliases: ['capture', 'catch', 'knock off', 'japgi'],
      icon: 'attack',
    },
    stack: {
      about: ['they move together from now on'],
      aliases: ['stack', 'piggyback', 'join', 'eopgi'],
    },
    home: { label: 'home', aliases: ['finish', 'goal', 'off the board'] },
  },
  view(s, ctx) {
    const { sides, last, pieces } = s;
    const { me } = ctx;
    const steps = stepsOf(s.dice);
    const open = ctx.myTurn && steps ? choices(sides, me) : [];
    const ends = open.map((from) => landing(from, steps));
    const order = sides.map((_, k) => (me + k) % sides.length);
    const live = !!last && !ctx.result;

    const cells: MiniPlace[] = [];
    for (let at = 1; at < HOME; at++) {
      const who = holder(sides, at);
      const n = who < 0 ? 0 : sides[who][at];
      const held = n ? (n === 1 ? `{${who}'s} piece` : `{${who}'s} ${n} pieces`) : '';
      cells.push({
        tint: isBig(at) ? 'accent' : undefined,
        last: live && last.to === at,
        piece: n ? { seat: who } : at === GATE ? { mark: 'up' } : undefined,
        count: n > 1 ? n : undefined,
        faint: !n && at === GATE,
        a11y: { label: [cap(nameOf(at)), held].filter(Boolean).join(', '), thing: kind(at) },
      });
    }
    cells.push({ bare: true, piece: { mark: 'flag' }, a11y: { label: 'Home', thing: 'home' } });
    for (const seat of order) {
      const n = sides[seat][START];
      cells.push({
        bare: true,
        piece: n ? { seat } : { mark: 'ring' },
        faint: !n,
        count: n,
        a11y: `{${seat}'s} pieces waiting: ${n}`,
      });
    }

    const small = ctx.room === 'watch';
    const items: MiniChoice[] = [];
    const moves = open.map((from, k) => {
      const to = ends[k];
      const n = from === START ? 1 : sides[me][from];
      const who = to === HOME ? -1 : holder(sides, to);
      const hit = who >= 0 && who !== me;
      const join = who === me;
      const shared = ends.indexOf(to) !== ends.lastIndexOf(to);
      const what =
        from === START ? 'Enter a piece' : `Move ${n > 1 ? 'stack' : 'piece'} on ${the(from)}`;
      const short = (at: number) =>
        at === START
          ? 'Enter'
          : at === HOME
            ? 'home'
            : at === CENTER
              ? 'center'
              : at > GATE
                ? `cut ${at - GATE}`
                : String(at);
      if (small)
        items.push({
          label: `${short(from)} to ${short(to)}`,
          mark: hit
            ? 'cross'
            : join
              ? 'plus'
              : to === HOME
                ? 'flag'
                : turnsOff(to)
                  ? 'star'
                  : undefined,
        });
      const wins = to === HOME && sides[me][HOME] + n === pieces;
      return {
        // A landing two pieces share, or one holding a piece of your own, is reached from the mover.
        to: small
          ? `go:${k}`
          : shared || join
            ? from === START
              ? bench(0)
              : place(from)
            : place(to),
        move: ['move', from] as [string, number],
        step: 21 - left(from),
        enters: from === START,
        ends: [from === START ? bench(0) : place(from), place(to)] as [number, number],
        hits: hit,
        a11y: {
          label:
            to === HOME
              ? `Bring ${n > 1 ? 'stack' : 'piece'} on ${the(from)} home`
              : `${what} to ${the(to)}${hit ? ' and capture' : join ? ' and stack' : ''}`,
          thing: hit
            ? 'capture'
            : join
              ? 'stack'
              : to === HOME
                ? 'home'
                : turnsOff(to)
                  ? 'turn'
                  : undefined,
          icon: to === HOME ? ('score' as const) : undefined,
          about: [
            hit && `captures ${taken(who, sides[who][to])}`,
            join && `makes a stack of ${n + sides[me][to]}`,
            (hit || join) && turnsOff(to) && 'the next move takes the shortcut',
            wins ? 'wins the game' : to === HOME && `brings ${count(n)} home`,
            !hit && !wins && earnsThrow(steps) && 'you throw again',
          ],
          value: hit ? sides[who][to] : undefined,
        },
      };
    });

    const again = !!last && last.seat === me && (last.taken > 0 || earnsThrow(last.steps));
    const told = news(last);
    const race = miniRace(s, ctx, {
      faces: BINARY,
      most: STICKS,
      total: stepsOf,
      moves,
      lead: again
        ? `${last.taken ? 'Captured!' : `${NAMES[last.steps]}!`} Extra throw.`
        : last?.taken
          ? `{${last.seat}} captured ${count(last.taken)}.`
          : told || `${NAMES[steps]}.`,
    });
    const dice = race.parts.map((p) => ({
      a11y: 'Sticks',
      dice: { ...(p as { dice: MiniDice }).dice, look: 'sticks' as const },
    }));
    const waiting = order
      .slice(1)
      .map((seat) => `{${seat}} has ${sides[seat][START]}`)
      .join(', ');
    return {
      ...race,
      prompt: ctx.result ? undefined : race.prompt || told,
      parts: small
        ? items.length
          ? [{ id: 'go', a11y: 'Moves', choices: { items, cols: 1 } }]
          : dice
        : [
            {
              a11y: 'Board',
              ...(ctx.voice ? { directions: false as const } : {}),
              track: {
                places: board(sides.length),
                cells,
                links: LINKS,
                look: 'dots',
                upright: true,
              },
            },
            ...dice,
          ],
      a11y: {
        label: `${told} You have ${sides[me][START]} waiting, ${waiting}.`.trim(),
        about: [!ctx.result && `first to bring ${pieces} pieces home wins`],
      },
    };
  },
});

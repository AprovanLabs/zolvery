// Films staged positions of race games built on `courseRace`. The first throw is given,
// and the seed is chosen so the game's own later throws allow the moves that follow.
import type { At, Take } from 'kit';
import { type CourseLayout, type CourseMove, type CourseRace, courseArgs, courseCell } from 'zolvery';
import { aim, press, tap } from './steady';

export type Go = {
  /** The step the moving piece stands on, -1 for the base. */
  from: number;
  /** The count to play. Without it any count will do. */
  by?: number;
  /** Moves the whole stack. */
  stack?: boolean;
  /** Anything else the move must do. */
  ok?: (m: CourseMove) => boolean;
  /** Seconds spent showing the way, and after the move. */
  look?: number;
  gap?: number;
};

export type Scene = {
  at: number[];
  dice: number[];
  moves: Go[];
  /** What must hold once the last move is made. */
  end?: (s: any, match: any) => boolean;
  lead?: number;
  tail?: number;
  open?: Record<string, any>;
};

/** Plays a scene's `n` moves, slowing each one down so the pieces are easy to follow. */
export const follow = (n: number, slow = 0.7) => ({
  seg: Array.from({ length: n }, (_, k): [At, At, number?][] => [
    [k ? `m${k - 1}+0.6` : 0, `m${k}`, 1.1],
    [`m${k}`, `m${k}+0.6`, slow],
  ]).flat().concat([[`m${n - 1}+0.6`, 'end', 1.1]]),
});

const cell = (i: number) => `.z-course-track [data-cell="${i}"]`;

/** The step of owner `o` on the square where the first seat stands at step `step`. */
export const across = (race: CourseRace<any>, s: any, o: number, step: number) => {
  const c = race.course(s);
  const k = c.routes[o].indexOf(c.routes[0][step]);
  if (k < 0) throw new Error(`seat ${o} never reaches step ${step}`);
  return k;
};

export function staged(race: CourseRace<any>, layout: (seats: number) => CourseLayout, OPEN: Record<string, any>) {
  const open = { w: 480, h: 860, dpr: 2.3, speed: 'brisk', css: '.z-board > .z-status,.z-dice-foot,.z-course-extra{display:none!important}', ...OPEN };

  async function attempt(s: any, sc: Scene, seed: number) {
    let match = await s.start({ ...open, ...sc.open, seed });
    if (match.turn[0] !== 0) return null;
    const patch = { at: sc.at, turn: 0, dice: sc.dice, thrown: { seat: 0, dice: sc.dice }, passed: [], spent: [], bonus: false, last: null, plies: 20 };
    match = { ...match, state: { ...match.state, ...patch } };
    const log: { seat: number; m: CourseMove; before: any; go: Go }[] = [];
    for (const go of sc.moves) {
      if (match.result || match.state.passed.length) return null;
      const m = race.moves(match.state).find((m) => m.from === go.from && (go.by === undefined || m.by === go.by) && m.size > 1 === !!go.stack && (!go.ok || go.ok(m)));
      if (!m) return null;
      log.push({ seat: match.state.turn, m, before: match.state, go });
      match = await s.move(match, ['move', courseArgs(m)]);
    }
    if (match.state.passed.length || (sc.end && !sc.end(match.state, match))) return null;
    return { seed, patch, log };
  }

  async function find(s: any, sc: Scene) {
    for (let seed = 1; seed <= 3000; seed++) {
      const r = await attempt(s, sc, seed);
      if (r) return r;
    }
    throw new Error(`no seed allows the moves from ${sc.at.join()}`);
  }

  const ends = ({ m, before }: { m: CourseMove; before: any }) => {
    const course = race.course(before), l = layout(before.seats);
    return [courseCell(course, l, m.owner, m.from), courseCell(course, l, m.owner, m.to)];
  };

  /** Films one scene. Each move is marked m0, m1, ... */
  function film(sc: Scene): Take {
    let log: NonNullable<Awaited<ReturnType<typeof attempt>>>['log'] = [];
    return {
      open: { ...open, ...sc.open },
      async prepare(s) {
        const r = await find(s, sc);
        log = r.log;
        return { seed: r.seed, patch: r.patch, hold: true };
      },
      async setup(c) {
        await c.skip(1500, 100);
        await c.around(['.z-seats', '.z-course-track', '.z-dice-row'], 10);
      },
      async play(c) {
        await c.rec(sc.lead ?? 0.35);
        for (const [k, { seat, m, before, go }] of log.entries()) {
          const mv = ['move', courseArgs(m)];
          if (seat) {
            c.mark('m' + k);
            await c.bot(mv);
          } else {
            const [from, to] = ends({ m, before }).map(cell);
            const all = race.moves(before).filter((x) => x.from === m.from && x.owner === m.owner);
            // The board offers a stack's move only where one piece can't make it.
            const ways = all.filter((x) => x.size === 1 || !all.some((y) => y.size === 1 && y.by === x.by));
            const look = go.look ?? 0.45;
            if (!ways.some((x) => x.by === m.by && x.size === m.size)) await tap(c, to, 0.2);
            else if (ways.length > 1) {
              if (!(await c.loc(from + '[data-selected]').count())) await press(c, from, 0.2);
              await aim(c, to, look);
            } else {
              const p = await c.mid(from);
              await c.page.mouse.move(p.x, p.y);
              await c.settle();
              await c.rec(look);
              await c.page.mouse.move(1, 1);
              await tap(c, to, 0.1);
            }
            c.mark('m' + k);
            await c.move(mv);
          }
          await c.rec(go.gap ?? 1.1);
        }
        await c.rec(sc.tail ?? 0.3);
      },
    };
  }

  /** Prints the seed and moves of each scene. */
  const show = (scenes: Record<string, Scene>) => async (s: any) => {
    for (const [name, sc] of Object.entries(scenes)) {
      const r = await find(s, sc);
      console.log(name, r.seed, r.log.map(({ seat, m, before }) => `${seat}:[${before.dice}] ${m.from}>${m.land}>${m.to}${m.hit.length ? ' X' + m.hit.length : ''}`).join('  '));
    }
  };

  return { film, show };
}

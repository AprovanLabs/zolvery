import { describe, expect, it } from 'vitest';
import { type Entry, SCENE } from 'zolvery';
import { play } from 'zolvery/test';
import { entryOf, LEAD, plan, replay, rung } from './art';
import bank from './boards.txt';
import {
  BUMP,
  type Course,
  checkPieces,
  fits,
  flipped,
  LONGEST,
  MOST,
  type Piece,
  pack,
  RAMP,
  run,
  SPRING,
  settle,
  spotAt,
  suggest,
  unpack,
} from './course';
import { game } from './game';
import { editSound, soundsOf } from './sounds';

const LINES = bank.trim().split('\n');
const DAYS = LINES.map(unpack);

const OPEN: Course = {
  name: 'Open',
  start: [100, 30],
  cup: [100, 320],
  bells: [
    [100, 100],
    [100, 180],
    [100, 260],
  ],
  ledges: [],
  pegs: [],
};

describe('marble runs', () => {
  it('falls straight into a cup below', () => {
    const r = run(OPEN, []);
    expect(r.end).toBe('cup');
    expect(r.solved).toBe(true);
    expect(run(OPEN, [])).toEqual(r);
  });

  it('rolls off ramps, bounces off bumpers, and flies off springs', () => {
    const right = run(OPEN, [[RAMP, 110, 150, 4]]);
    expect(right.end).toBe('out');
    expect(right.hits[0]).toBeGreaterThan(0);
    expect(spotAt(right.track, right.time)[0]).toBeGreaterThan(150);
    const left = run(OPEN, [[RAMP, 90, 150, 1]]);
    expect(spotAt(left.track, left.time)[0]).toBeLessThan(60);

    const bumped = run(OPEN, [[BUMP, 90, 200, 0]]);
    expect(spotAt(bumped.track, bumped.time)[0]).toBeGreaterThan(150);

    const thrown = run(OPEN, [[SPRING, 100, 250, 3]]);
    const top = Math.min(...thrown.track.filter((_, i) => i % 3 === 2 && thrown.track[i - 2] > 1));
    expect(top).toBeLessThan(200);
  });

  it('needs every bell as well as the cup', () => {
    const r = run({ ...OPEN, bells: [[250, 100], ...OPEN.bells.slice(1)] }, []);
    expect(r.end).toBe('cup');
    expect(rung(r)).toBe(2);
    expect(r.solved).toBe(false);
  });

  it('keeps pieces apart and checks what players send', () => {
    const a: Piece = [RAMP, 150, 150, 4];
    expect(fits(OPEN, [a], [BUMP, 150, 150, 0])).toBe(false);
    expect(fits(OPEN, [], [BUMP, 100, 320, 0])).toBe(false);
    const b = settle(OPEN, [a], [BUMP, 153, 150, 0])!;
    expect(fits(OPEN, [a], b)).toBe(true);
    expect(flipped(a)).toBe(1);
    expect(checkPieces(OPEN, [a, b])).toEqual([a, b]);
    expect(() => checkPieces(OPEN, 'x')).toThrow();
    expect(() => checkPieces(OPEN, [[RAMP, 155, 150, 0]])).toThrow();
    expect(() => checkPieces(OPEN, [[RAMP, 150, 150, 6]])).toThrow();
    expect(() => checkPieces(OPEN, [[7, 150, 150, 0]])).toThrow();
    expect(() => checkPieces(OPEN, [a, a])).toThrow();
    expect(() => checkPieces(OPEN, Array(MOST + 1).fill(a))).toThrow();
  });
});

describe('boards', () => {
  it('has many boards with their own names', () => {
    expect(DAYS.length).toBeGreaterThanOrEqual(100);
    expect(new Set(DAYS.map((d) => d.course.name)).size).toBe(DAYS.length);
    expect(pack(DAYS[0])).toBe(LINES[0]);
    expect(() => unpack('nope')).toThrow(/unreadable/);
    expect(() => unpack(null)).toThrow(/unreadable/);
  });

  for (let from = 0; from < DAYS.length; from += 40)
    it(`solves boards ${from + 1} to ${from + 40} several ways`, () => {
      const bad: string[] = [];
      for (const { course, runs } of DAYS.slice(from, from + 40)) {
        const bare = run(course, []);
        if (bare.end === 'cup' || rung(bare) > 1) bad.push(`${course.name} is too easy`);
        if (course.cup[0] > 210) bad.push(`${course.name} hides its cup under the replay button`);
        if (runs.length < 6) bad.push(`${course.name} has few examples`);
        for (const ps of runs) {
          const r = run(course, ps);
          if (!r.solved || r.time > LONGEST) bad.push(`${course.name} fails`);
          const e = entryOf(course, ps, r);
          const { shapes, time } = e.scene!;
          if (shapes.length > SCENE.shapes || time! > SCENE.time)
            bad.push(`${course.name} draws too much`);
          if (shapes.some((h) => 'trace' in h && h.trace![0] >= h.trace![1]))
            bad.push(`${course.name} traces backward`);
          if (JSON.stringify(e).length > 8000) bad.push(`${course.name} is too long`);
        }
      }
      expect(bad).toEqual([]);
    });

  it('sets a new piece in the path', () => {
    let caught = 0;
    for (const { course } of DAYS.slice(0, 20))
      for (const kind of [RAMP, BUMP, SPRING]) {
        const p = suggest(course, [], run(course, []), kind)!;
        if (run(course, [p]).hits[0] >= 0) caught++;
      }
    expect(caught).toBeGreaterThan(50);
  });

  it('draws the trail close behind the marble', () => {
    let worst = 0;
    for (const { course, runs } of DAYS.slice(0, 20)) {
      const r = run(course, runs[0]);
      for (const h of replay(course, runs[0], r).shapes) {
        if (!('path' in h) || !h.trace) continue;
        const far = [0];
        for (let i = 2; i < h.path.length; i += 2)
          far.push(
            far.at(-1)! + Math.hypot(h.path[i] - h.path[i - 2], h.path[i + 1] - h.path[i - 1]),
          );
        const [from, to] = h.trace;
        const t = (from + to) / 2 - LEAD;
        if (t > r.time) continue;
        const half = far.at(-1)! / 2;
        const k = far.findIndex((f) => f >= half);
        const u = (half - far[k - 1]) / (far[k] - far[k - 1]);
        const x = h.path[2 * k - 2] + (h.path[2 * k] - h.path[2 * k - 2]) * u;
        const y = h.path[2 * k - 1] + (h.path[2 * k + 1] - h.path[2 * k - 1]) * u;
        const [mx, my] = spotAt(r.track, t);
        worst = Math.max(worst, Math.hypot(x - mx, y - my));
      }
    }
    expect(worst).toBeGreaterThan(0);
    expect(worst).toBeLessThan(16);
  });

  it('sounds each bell and the landing in order', () => {
    const { course, runs } = DAYS[0];
    const r = run(course, runs[0]);
    const heard = soundsOf(runs[0], r);
    expect(heard.filter((b) => b.sound === 'ding').map((b) => b.how?.pitch)).toEqual([0, 4, 7]);
    expect(heard.at(-1)).toMatchObject({ t: r.time + LEAD, sound: 'drop' });
    expect(soundsOf([], run(course, [])).at(-1)?.sound).toBe('oops');
    const a: Piece = [RAMP, 100, 100, 1];
    expect(editSound([], [a])).toBe('place');
    expect(editSound([a], [])).toBe('take');
    expect(editSound([a], [[RAMP, 100, 100, 2]])).toBe('flip');
    expect(editSound([a], [a])).toBeNull();
  });

  it('draws a full board within limits', () => {
    const { course } = DAYS[0];
    const ps: Piece[] = [];
    for (let i = 0; i < MOST; i++) ps.push(suggest(course, ps, run(course, ps), SPRING)!);
    const r = run(course, ps);
    const film = replay(course, ps, r);
    expect(film.shapes.length).toBeLessThanOrEqual(SCENE.shapes);
    expect(film.time!).toBeLessThanOrEqual(SCENE.time);
    const still = plan(course, ps, r, 0);
    expect(still.under.shapes.length + still.over.shapes.length).toBeLessThan(SCENE.shapes);
  });
});

describe('marble detour', () => {
  it("enters one working run on today's board", async () => {
    const m = await play(game, { day: '2026-12-31' });
    const { course, runs } = m.state;
    expect(m.manifest.boards[0]).toMatchObject({
      period: 'day',
      votes: { style: 'rate', labels: ['Plain', 'Clever', 'Brilliant'] },
    });
    expect(await m.view(0)).toEqual({ course, at: -1, built: null, others: [] });
    expect(await m.refused(['enter', []])).toMatch(/every bell/);
    expect(await m.refused(['enter', [[0, 1, 1, 0]]])).toMatch(/can't go/);
    await m.move(['enter', runs[1]]);
    expect(m.result).toEqual({ winners: [0], label: 'Marble run entered' });
    const [e] = (await m.entries()) as { entry: Entry; prompt: string; examples: Entry[] }[];
    expect(e.prompt).toBe(course.name);
    expect(e.entry).toEqual(entryOf(course, runs[1]));
    expect(e.examples).toHaveLength(runs.length);
  });

  it('refuses a run that misses the cup', async () => {
    const course: Course = { ...OPEN, cup: [250, 320] };
    const m = await play(game, { content: { board: pack({ course, runs: [[]] }) } });
    expect(await m.refused(['enter', []])).toMatch(/cup/);
    await expect(play(game, { content: { board: 7 } })).rejects.toThrow();
  });

  it('changes boards from day to day and lets the bot finish', async () => {
    const a = await play(game, { day: '2027-01-01' });
    const b = await play(game, { day: '2027-01-02' });
    expect(a.state.course.name).not.toBe(b.state.course.name);
    await a.autoplay();
    expect(await a.entries()).toHaveLength(1);
  });

  it('keeps practice off the board and shows other ways after', async () => {
    const m = await play(game, { seed: 'p', daily: false });
    expect((await m.view(0)).others).toEqual([]);
    await m.autoplay();
    expect(m.result?.label).toMatch(/^Solved with/);
    expect((await m.view(0)).others).toEqual(m.state.runs);
    expect(await m.entries()).toEqual([]);
  });
});

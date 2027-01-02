import { expect, it } from 'vitest';
import { SCENE } from 'zolvery';
import { entryOf, rung } from '../../games/marble-detour/art';
import bank from '../../games/marble-detour/boards.txt';
import { LONGEST, run, unpack } from '../../games/marble-detour/course';

const LINES = bank.trim().split('\n');
const DAYS = LINES.map(unpack);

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

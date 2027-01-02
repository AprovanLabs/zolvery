import { video, type Take } from 'kit';
import { replay, shifted } from 'repo/games/odd-haul/play';
import { build, FLOORS, PIECES, room, solve, spell, spellWay, write } from 'repo/games/odd-haul/yard';
import { cell, finish, staged } from './shared/puzzles';

/** A yard drawn in rows, with the walker as @ and blocks as capitals, and its shortest answer. */
function yard(rows: string[]) {
  const floor: number[] = [], found: [number, number][] = [];
  [...rows.join('')].forEach((ch, c) => {
    const k = ch === '@' || /[A-Z]/.test(ch) ? PIECES.indexOf(ch.toLowerCase()) : -1;
    if (k >= 0) found.push([k, c]);
    floor.push(k >= 0 ? 0 : FLOORS.indexOf(ch));
  });
  found.sort((a, b) => a[0] - b[0]);
  const y = write(build(rows[0].length, floor, found.map((f) => f[0]), found.map((f) => f[1]), new Set()));
  const r = room(y), way = solve(r).way;
  if (!way) throw new Error(`no way through ${spell(y)}`);
  return { y, r, way };
}

/** Walks the shortest way, pausing after each push. */
function haul(rows: string[], walk = 0.12, rest = 0.4): Take {
  const { y, r, way } = yard(rows), all = replay(y, way);
  return {
    open: staged(`${spell(y)}=${spellWay(way)}`),
    crop: '.oh-yard', pad: 12,
    async setup(c) { await c.skip(500); },
    async play(c) {
      await c.rec(0.2);
      for (const [k, d] of way.entries()) {
        const pushed = shifted(r, all[k], all[k + 1]);
        if (pushed) c.mark('m' + k);
        await c.click(cell(c, r.next[all[k].at[0] * 4 + d]), { mark: pushed });
        if (k < way.length - 1) await c.rec(pushed ? rest : walk);
      }
      await finish(c);
    },
  };
}

const ROLL = ['....@#', '....B.', '.R.oo.', '......', '##...#'];
const PULL = ['####B#', '####.#', '....o.', '.@M...', '##...#'];

export default video({
  hook: 'Round blocks roll until something stops it',
  caption: 'Push blocks onto every target in a daily puzzle with a new mix of odd tricks, like magnets and portals.',
  takes: { a: haul(ROLL), b: haul(PULL, 0.1, 0.7) },
  parts: [
    { take: 'a', say: 'What do you push first?', cap: 'The square one stops the round one' },
    { take: 'b', head: 'Magnets pull in any block in line', say: 'How do you get that block out?', cap: 'Push the magnet in line below it' },
  ],
});

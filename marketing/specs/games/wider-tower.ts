import { video, type Take } from 'kit';
import * as T from 'repo/games/wider-tower/tower';

/** Plays all but the last `left` moves, then taps those out. */
function tower(seed: number, left: number): Take {
  let st: any;
  return {
    open: { seed, settings: { level: 'easy' }, w: 440, h: 700, room: 500, dpr: 2.5, speed: 'normal' },
    async prepare(s, o) {
      st = (await s.start(o)).state;
      return { replay: st.known.slice(0, -left).map((m: number) => ({ seat: 0, move: ['shift', m] })) };
    },
    async setup(c) { await c.skip(500); await c.fit('.w-pegs', 8); },
    async play(c) {
      const tap = async (i: number) => {
        const peg = c.loc('.w-peg').nth(i), b = await c.box(peg);
        const x = b.x + b.width / 2, y = b.y + b.height - 50;
        c.tap(x, y);
        await c.page.mouse.click(x, y);
        await c.page.mouse.move(1, 1);
        await c.settle();
      };
      await c.rec(0.2);
      for (const m of st.known.slice(-left)) {
        await tap(T.fromOf(m));
        await c.rec(0.4);
        await tap(T.toOf(m));
        await c.rec(0.6);
      }
      await c.recUntil(c.over, 1);
      await c.rec(left > 2 ? 1.0 : 1.3);
    },
  };
}

export default video({
  hook: 'Every disc grows when you move it',
  caption: 'Stack every disc on the flagged peg. Each disc grows one size wider whenever you move it.',
  takes: { a: tower(21, 2), b: tower(73, 3) },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'Which disc goes on the goal first?', cap: 'The 6 grows to 7, then the 5 to 6' },
    { take: 'b', from: 0, to: 'end', head: 'Discs only land on wider discs', say: 'How do you stack these in three?', cap: 'Grow the 5 aside so the 6 fits on it' },
  ],
  find: {
    // Endings with one right first move and another move onto the goal that fails.
    async ends(s) {
      for (let seed = 1; seed <= 300; seed++) {
        const st = (await s.start({ seed, settings: { level: 'easy' } })).state;
        for (const left of [2, 3]) {
          const pegs = T.replay(st.start, st.known.slice(0, -left)), tail: number[] = st.known.slice(-left);
          const ms = T.legal(pegs);
          const rest = ms.map((m) => T.solve(T.shift(pegs, m), st.goal, 5000).path);
          if (rest.filter((r) => r && r.length === left - 1).length !== 1) continue;
          const trap = ms.find((m, k) => T.toOf(m) === st.goal && (!rest[k] || rest[k]!.length > left - 1));
          if (trap === undefined) continue;
          let now = pegs;
          const said = tail.map((m) => { const d = T.top(now[T.fromOf(m)]); now = T.shift(now, m); return `${d}:${T.fromOf(m)}>${T.toOf(m)}`; });
          console.log(seed, left, 'goal', st.goal, JSON.stringify(pegs), said.join(' '), 'trap', T.top(pegs[T.fromOf(trap)]), rest[ms.indexOf(trap)] ? 'slow' : 'dead');
        }
      }
    },
  },
});

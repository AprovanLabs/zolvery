import { video, type Take } from 'kit';
import * as P from 'repo/games/hide-the-thorns/paper';
import { bank, finish, staged } from './shared/jan1-puzzles';

/** Picks the crease of the one fold ahead of time, then shows and taps the side that goes on top. */
function sheet(content: string): Take {
  let t: P.Turn, s: P.Folded, st: any;
  return {
    open: staged(content, [], { w: 480, css: '.ht-tab[aria-pressed="false"]{visibility:hidden}' }),
    async setup(c) {
      st = await c.state();
      t = P.readFold(st.solution[0])!;
      s = P.flat(st);
      for (let k = 0; k < P.creaseOf(s, t); k++) await c.key(t.way % 2 ? 'ArrowDown' : 'ArrowRight');
      await c.fev(() => (document.activeElement as any)?.blur?.());
      await c.skip(600);
      await c.around(['.ht-area', '.ht-tab[aria-pressed="true"]', '.ht-dock'], 10);
    },
    async play(c) {
      await c.rec(0.3);
      const side = await c.mid(`.ht-side[data-way="${t.way}"]`);
      await c.page.mouse.move(side.x, side.y);
      await c.rec(0.5);
      c.mark('fold');
      await c.click(`.ht-side[data-way="${t.way}"]`);
      await finish(c, 3);
    },
  };
}

// The fold itself takes under half a second, so it plays slowed down.
const seg: [any, any, number?][] = [[0, 'fold'], ['fold', 'fold+0.45', 0.6], ['fold+0.45', 'end']];

export default video({
  hook: 'Cover the thorns and keep the flowers showing',
  caption: 'The side you fold lands on top. Hide all the thorns and keep every flower in view.',
  takes: {
    a: sheet('1 .ft./f..t/..t./f..t=r2'),
    b: sheet('1 .o.f/o.../f.t./tf.t=d2'),
  },
  parts: [
    { take: 'a', seg, say: 'Which half goes on top?', cap: 'The left, so the flowers stay in view' },
    { take: 'b', seg, head: 'You can still see flowers through the holes', say: 'Which half goes on top now?', cap: 'The top, so its holes land on flowers' },
  ],
  find: {
    // Stored sheets whose last fold halves the paper, where folding the other way buries flowers.
    halves() {
      for (const line of bank('hide-the-thorns')) {
        const [text, way] = line.split('='), p = P.readPaper(text), steps = way.match(/../g)!;
        const s = P.follow(p, steps.slice(0, -1)).at(-1)!, t = P.readFold(steps.at(-1))!;
        if (t.size * 2 !== P.along(s, t.way) || Math.min(s.rows, s.cols) < 3) continue;
        const other = P.tally(p, P.fold(s, P.turnAt(s, (t.way + 2) % 4, P.creaseOf(s, t))));
        const was = P.tally(p, s);
        if (was.thorns - was.hidden >= 2 && other.showing < other.flowers) console.log(line, 'thorns left', was.thorns - was.hidden);
      }
    },
  },
});

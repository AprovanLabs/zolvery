import { video, drag, ease, type Cap, type Take } from 'kit';
import { bank } from 'repo/games/where-it-lands/rules';

const idOf = (t: string) => { for (let i = 0; i < bank.size; i++) if (bank.text(i) === t) return i; throw new Error('no pair ' + t); };
const press = async (c: Cap, name: string) => { await c.skip(450, 100); await c.click(c.btn(name), { mark: false, dom: true }); await c.skip(500, 100); };

async function rail(c: Cap) {
  const r = await c.box('.w-rail');
  return (v: number) => ({ x: r.x + (r.width * v) / 100, y: r.y + r.height / 2 });
}
/** Drags the marker through several places, overshooting a little as people do. */
async function slideTo(c: Cap, path: number[], secs: number[]) {
  const P = await rail(c);
  c.cue('slideLong', 0.6);
  await drag(c, [P(path[0]), P(path[1])], secs[0], { hold: 0.1, release: false });
  for (let k = 1; k < path.length - 1; k++) {
    c.cue('slide', 0.45);
    await c.rec(secs[k], (i, n) => { const p = P(path[k] + (path[k + 1] - path[k]) * ease((i + 1) / n)); c.finger(p.x, p.y); return c.page.mouse.move(p.x, p.y); });
  }
  await c.page.mouse.up(); await c.page.mouse.move(1, 1);
  await c.fev(() => (document.activeElement as any)?.blur?.());
  await c.settle();
}
async function lock(c: Cap, wait: number) { await c.click(c.btn('Lock in'), { dom: true }); c.mark('lock'); await c.rec(wait); }

function turn(pair: string, spot: number, n: number, score: number, o: { peek?: boolean; first?: number; start?: number }, play: (c: Cap) => Promise<void>): Take {
  return {
    open: { seed: 3, w: 440, h: 700, room: 528, portrait: false, dpr: 2.5, speed: 'normal',
      css: '.z-board{padding:14px!important;box-sizing:border-box}.w-play{height:auto!important;min-height:500px}.w-end{min-height:0!important}.z-handoff .z-hide{visibility:hidden}' },
    async prepare(s, op) {
      const st = (await s.start(op)).state;
      const past = Array.from({ length: n }, (_, i) => ({ prompt: 200 + i, flipped: false, spot: 50, guesses: [50] }));
      return { patch: { past, roster: { ...st.roster, at: n % 4, scores: [score] }, turn: { prompt: idOf(pair), flipped: false, spot, guesses: o.first === undefined ? [] : [o.first] } } };
    },
    async setup(c) {
      if (o.first === undefined) {
        await press(c, 'Show the spot');
        if (!o.peek) await press(c, 'Hide spot');
      }
      await c.skip(500, 100);
      if (o.start !== undefined) { const p = (await rail(c))(o.start); await c.page.mouse.click(p.x, p.y); await c.page.mouse.move(1, 1); await c.fev(() => (document.activeElement as any)?.blur?.()); await c.skip(400, 100); }
      const b = await c.bounds(['.w-play'], 12);
      c.setClip({ ...b, height: 524 });
    },
    play,
  };
}

export default video({
  hook: 'Is lasagna closer to a nibble or a feast?',
  caption: 'Give one clue that points to a hidden spot between two opposites. For 2 to 8 people on one team.',
  takes: {
    a: turn('A nibble', 74, 2, 4, { start: 28 }, async (c) => {
      await c.rec(0.5);
      await slideTo(c, [28, 86, 70, 75], [1.0, 0.6, 0.4]);
      await c.rec(0.3);
      await lock(c, 1.8);
    }),
    b: turn('Chore', 62, 3, 7, { peek: true }, async (c) => {
      await c.rec(2.0);
      await c.click(c.btn('Hide spot'), { dom: true });
      c.mark('hid');
      await c.rec(0.5);
      await slideTo(c, [30, 60, 52], [0.8, 0.4]);
      await c.rec(0.3);
      await lock(c, 1.6);
    }),
    c: turn('Tiny favor', 30, 7, 18, { first: 68 }, async (c) => {
      await c.rec(0.5);
      await slideTo(c, [68, 24, 31], [1.2, 0.5]);
      await c.rec(0.3);
      await lock(c, 2.0);
    }),
  },
  parts: [
    { take: 'a', from: 0.2, to: 'end', cap: 'Dead on the hidden spot scores 3' },
    { take: 'b', seg: [[0.2, 'hid+0.1'], ['hid+0.4', 'end']], cap: 'Only the clue-giver sees the target' },
    { take: 'c', from: 0.2, to: 'end', cap: 'Missed? Ask for a second clue' },
  ],
});

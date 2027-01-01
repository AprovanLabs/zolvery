import { video, type Cap, type Take } from 'kit';
import { promptBank } from 'zolvery';
import text from 'repo/games/watch-me-draw/prompts.txt';

const bank = promptBank(text);
const ids = (w: string[]) => w.map((t) => { for (let i = 0; i < bank.size; i++) if (bank.text(i) === t) return i; throw new Error('no prompt ' + t); });
const press = async (c: Cap, l: any) => { await c.click(l, { mark: false, dom: true }); await c.skip(450, 100); };

type Pt = number[];
const arc = (cx: number, cy: number, rx: number, ry = rx, a0 = 0, a1 = 360, n = 28): Pt[] =>
  Array.from({ length: n + 1 }, (_, i) => { const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; });
const wave = (y: number, x0: number, x1: number, amp = 2.5, f = 4): Pt[] =>
  Array.from({ length: 40 }, (_, i) => { const x = x0 + ((x1 - x0) * i) / 39; return [x, y + amp * Math.sin(x / f)]; });
const curve = (a: Pt, b: Pt, z: Pt, n = 14): Pt[] =>
  Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [u * u * a[0] + 2 * u * t * b[0] + t * t * z[0], u * u * a[1] + 2 * u * t * b[1] + t * t * z[1]]; });

const SAILBOAT: Pt[][] = [
  [[18, 68], [82, 68], [70, 82], [30, 82], [18, 68]],
  [[50, 68], [50, 10]],
  [[54, 14], ...curve([54, 14], [70, 34], [80, 60]), [54, 60], [54, 14]],
  [[46, 24], [46, 60], [26, 60], [46, 24]],
  [[50, 10], [50, 2], [62, 6], [50, 10]],
  wave(90, 8, 92),
  arc(16, 18, 8),
];

// A house drawn without lifting the pen.
const HOUSE: Pt[][] = [[
  [22, 88], [22, 44], [78, 88], [78, 44], [22, 88], [78, 88], [78, 44], [22, 44], [50, 14], [78, 44],
]];

const LEAKY: Pt[][] = [
  // cloud and rain
  [...arc(30, 16, 9, 7, 90, 270, 10), ...arc(46, 10, 11, 8, 180, 330, 10), ...arc(64, 15, 10, 8, 240, 450, 12), [30, 23]],
  [[30, 27], [28, 32]], [[44, 27], [42, 32]], [[58, 27], [56, 32]], [[70, 27], [68, 32]],
  // roof with a hole, walls
  [[14, 62], [50, 36], [58, 42], [60, 47], [64, 46], [86, 62]],
  [[22, 57], [22, 94], [78, 94], [78, 57]],
  // drips and a bucket
  curve([61, 52], [58, 57], [61, 58], 6).concat(curve([61, 58], [64, 57], [61, 52], 6)),
  curve([61, 64], [58, 69], [61, 70], 6).concat(curve([61, 70], [64, 69], [61, 64], 6)),
  [[52, 78], [70, 78], [67, 93], [55, 93], [52, 78]],
  // window
  [[30, 68], [42, 68], [42, 80], [30, 80], [30, 68]],
];

/** Draws strokes given in a 0..100 box. The first `pre` are drawn off camera. */
async function sketch(c: Cap, strokes: Pt[][], secs: number, pre = 0, live = true) {
  const b = await c.box(c.frame.getByRole('application', { name: /Drawing pad/ }));
  const S = Math.min(b.width, b.height) * 0.9, ox = b.x + (b.width - S) / 2, oy = b.y + (b.height - S) / 2;
  const paths = strokes.map((st) => {
    let L = 0;
    return st.map(([x, y], i) => {
      const X = ox + (x / 100) * S, Y = oy + (y / 100) * S;
      if (i) L += Math.hypot(((x - st[i - 1][0]) / 100) * S, ((y - st[i - 1][1]) / 100) * S);
      return { x: X, y: Y, l: L };
    });
  });
  const total = paths.slice(pre).reduce((a, p) => a + p[p.length - 1].l, 0);
  const m = c.page.mouse;
  for (const [k, pts] of paths.entries()) {
    if ((k < pre) === live) continue;
    const L = pts[pts.length - 1].l;
    await m.move(pts[0].x, pts[0].y); await m.down();
    if (!live) { for (const p of pts.slice(1)) await m.move(p.x, p.y); await m.up(); continue; }
    if (k % 2 === pre % 2) c.cue('scribble', 0.5, (k % 4) - 2);
    c.finger(pts[0].x, pts[0].y, true);
    let j = 1;
    await c.rec(Math.max(0.1, (L / total) * secs), async (i, n) => {
      const e = ((i + 1) / n) * L;
      while (j < pts.length && pts[j].l <= e) { await m.move(pts[j].x, pts[j].y); j++; }
      let x = pts[pts.length - 1].x, y = pts[pts.length - 1].y;
      if (j < pts.length) { const a = pts[j - 1], z = pts[j], u = (e - a.l) / (z.l - a.l || 1); x = a.x + (z.x - a.x) * u + Math.sin(e / 9) * 0.8; y = a.y + (z.y - a.y) * u; await m.move(x, y); }
      c.finger(x, y);
    });
    await m.up();
    await c.rec(0.05);
  }
  await m.move(1, 1);
}

function drawing(deck: string, offer: string[], pick: number, art: Pt[][], o: { pre: number; secs: number; line?: boolean; choose?: boolean; end?: boolean }): Take {
  return {
    open: { w: 460, h: 580, dpr: 2.4, speed: 'normal', settings: { seconds: '60', pen: o.line ? 'line' : 'free' }, group: { scoring: 'teams', teams: 2, players: ['Maya', 'Theo', 'Priya', 'Sam'] },
      after: { deal: { stack: ids(offer) } },
      css: '.w-face{width:100%!important;align-self:stretch!important;flex:1!important}.z-turn-card[data-custom]{align-items:stretch!important}.z-sketchpad-tools,.z-sketchpad-hint,.z-hide{display:none!important}.z-party>.z-party-actions{display:none!important}.z-party:has(.z-recap) .z-heading p,.z-party-sub,.z-party>.z-scorecard:not(.z-recap){display:none!important}' },
    async setup(c) {
      await press(c, c.btn(new RegExp('^' + deck)).first());
      await press(c, c.btn('Start turn'));
      await press(c, c.btn('Show me'));
      if (o.choose) { await c.skip(400, 100); c.setClip({ x: 0, y: 0, width: c.w, height: c.h }); return; }
      await begin(c, pick, art, o.pre);
      await c.fit('.z-turn', 8);
    },
    async play(c) {
      if (o.choose) {
        await c.rec(1.3);
        await c.click(c.loc('.z-party-offers > *').nth(pick));
        c.mark('pick');
        await c.rec(0.4);
        await c.skip(3200, 100);
        await sketch(c, art, 0, o.pre, false);
        await c.skip(300, 100);
        c.mark('live');
      }
      await c.rec(0.4);
      await sketch(c, art, o.secs, o.pre);
      c.mark('done');
      await c.rec(0.5);
      if (!o.end) { await c.rec(0.8); return; }
      await c.click('.z-turn-got');
      c.mark('got');
      await c.recUntil(() => c.loc('.w-gallery').count(), 3);
      c.mark('recap');
      await c.rec(1.8);
    },
  };
}
async function begin(c: Cap, pick: number, art: Pt[][], pre: number) {
  await press(c, c.loc('.z-party-offers > *').nth(pick));
  await c.skip(3400, 100);
  await c.until(() => c.loc('.z-turn-card[data-tone="card"]').count());
  await sketch(c, art, 0, pre, false);
  await c.skip(6000, 500);
}

export default video({
  hook: 'Draw it before the timer runs out',
  caption: 'One person draws a secret prompt while everyone else shouts guesses. For 2 to 12 people.',
  takes: {
    a: drawing('Getting around', ['Sailboat', 'Treehouse', 'Traffic jam'], 0, SAILBOAT, { pre: 2, secs: 3.4 }),
    b: drawing('Around the house', ['House', 'Snow globe', 'Leaky roof'], 0, HOUSE, { pre: 0, secs: 3.4, line: true }),
    c: drawing('Around the house', ['Umbrella', 'Snow globe', 'Leaky roof'], 2, LEAKY, { pre: 7, secs: 1.6, choose: true, end: true }),
  },
  parts: [
    { take: 'a', from: 0.2, to: 'end', cap: 'Friends shout guesses while you sketch' },
    { take: 'b', from: 0.2, to: 'end', cap: 'Try drawing it all in one line' },
    { take: 'c', seg: [[0.2, 'pick+0.15'], ['live+0.2', 'got+0.5'], ['recap+0.1', 'end']], cap: 'Hard prompts are worth 3 points' },
  ],
});

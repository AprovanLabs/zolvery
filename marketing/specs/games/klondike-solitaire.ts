import { video, type Take, drag } from 'kit';
import * as K from 'repo/games/klondike-solitaire/rules';

/** Plays `n` moves of a seeded deal from move `from`. `finish` runs every card home. */
function deal(seed: number, from: number, o: { n?: number; gap?: number; drags?: number; finish?: boolean }): Take {
  let r: any, at = 0;
  return {
    open: { seed, settings: { level: 'easy' }, w: 480, h: 720, dpr: 2.3, auto: false },
    async prepare(s, op) {
      r = await s.play(await s.start(op), (m: any) => K.ready(m.state));
      at = from < 0 ? r.log.length + from : from;
      return { replay: r.log.slice(0, at) };
    },
    async setup(c) {
      await c.skip(600);
      const B = await c.box('.kl-table');
      c.setClip({ x: B.x, y: B.y, width: B.width, height: Math.min(B.height, 400) });
    },
    async play(c) {
      const card = (p: number, n = 1) => c.loc(`[data-pile="${p}"] .z-card`).nth(-n);
      await c.rec(0.3);
      let dragged = 0;
      for (const { move } of r.log.slice(at, at + (o.n ?? 99))) {
        if (move[0] === 'draw') { const p = await c.mid(c.loc('[data-pile="12"]')); c.tap(p.x, p.y); await c.move(move); await c.rec(0.3); continue; }
        const [f, to, n] = move[1];
        const b = await c.box(card(f, n));
        const p = { x: b.x + b.width / 2, y: b.y + Math.min(b.height / 2, n > 1 ? 10 : 99) };
        if (n > 1 && to < 7 && dragged < (o.drags ?? 0) && (await card(to).count())) {
          dragged++;
          const was = (await c.state()).moves, d = await c.mid(card(to));
          await drag(c, [p, { x: d.x, y: d.y - b.height / 2 + 30 }], 0.6);
          await c.skip(100);
          if ((await c.state()).moves === was) await c.move(move);
          await c.rec(0.3);
        } else { c.tap(p.x, p.y); await c.move(move); await c.rec(o.gap ?? 0.45); }
      }
      if (o.finish) {
        c.mark('finish');
        let st = await c.state();
        while (K.built(st) < 52) {
          let mv: any = null;
          for (let i = 0; i < 7 && !mv; i++) { const x = K.top(st.cols[i]); if (K.goesHome(st, x)) mv = ['play', [i, K.HOME + K.suit(x), 1]]; }
          if (!mv) { const x = K.top(st.waste); mv = K.goesHome(st, x) ? ['play', [K.WASTE, K.HOME + K.suit(x), 1]] : ['draw']; }
          await c.ev((mv) => (window as any).cap.host.move(mv), mv);
          await c.rec(mv[0] === 'draw' ? 0.07 : 0.12);
          st = await c.state();
        }
        c.mark('won');
        await c.rec(1.2);
      } else await c.rec(0.4);
    },
  };
}

export default video({
  hook: 'Build every suit from ace to king',
  caption: 'Classic Klondike with a new deal every day.',
  takes: {
    a: deal(23, 16, { n: 7, drags: 3 }),
    b: deal(3, 64, { n: 7, gap: 0.5 }),
    c: deal(12, -2, { gap: 0.35, finish: true }),
  },
  parts: [
    { take: 'a', from: 0.2, to: 'end', cap: 'Drag a whole run at once' },
    { take: 'b', from: 0.2, to: 'end', cap: 'Or tap a card to send it home' },
    { take: 'c', from: 0.2, to: 'won', cap: 'Every deal can be won' },
  ],
  find: {
    async deals(s) {
      for (let seed = 1; seed <= 30; seed++) {
        const r = await s.play(await s.start({ seed, settings: { level: 'easy' } }), (m) => K.ready(m.state));
        if (!K.ready(r.match.state)) continue;
        const st = r.match.state;
        let run = 0, at = 0, cur = 0;
        r.log.forEach((l: any, i: number) => { cur = l.move[0] === 'play' && i > 15 ? cur + 1 : 0; if (cur > run) { run = cur; at = i - cur + 1; } });
        console.log(seed, 'len', r.log.length, 'built', K.built(st), 'run', run, at);
      }
    },
    async short(s) {
      for (let seed = 1; seed <= 80; seed++) {
        const r = await s.play(await s.start({ seed, settings: { level: 'easy' } }), (m) => K.ready(m.state));
        if (!K.ready(r.match.state)) continue;
        const tall = (st: any) => Math.max(...st.cols.map((c: any, i: number) => st.down[i] * 0.4 + (c.length - st.down[i])));
        const end = r.match.state;
        if (K.built(end) >= 20 && K.built(end) <= 30 && tall(end) <= 8 && end.stock.length + end.waste.length < 4) console.log('end', seed, K.built(end), tall(end));
        for (let i = 10; i + 7 <= r.log.length; i += 3) {
          const w = r.log.slice(i, i + 7).map((l: any) => l.move);
          if (w.some((m: any) => m[0] !== 'play')) continue;
          const t = Math.max(...r.hist.slice(i, i + 8).map((m: any) => tall(m.state)));
          if (t > 8) continue;
          const home = w.filter((m: any) => m[1][1] >= 8).length, runs = w.filter((m: any) => m[1][2] > 1 && m[1][1] < 7 && r.hist[i].state.cols[m[1][1]].length).length;
          if (home >= 5) console.log('home', seed, i, home, t.toFixed(1));
          if (runs >= 3 && home <= 2) console.log('runs', seed, i, runs, t.toFixed(1));
        }
      }
    },
  },
});

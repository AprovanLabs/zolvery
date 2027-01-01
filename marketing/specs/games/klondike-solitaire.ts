import { video, WHERE, type Take, drag } from 'kit';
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
      c.setClip({ x: B.x, y: B.y, width: B.width, height: Math.min(B.height, 440) });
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
  format: 'highlights',
  hook: 'Solitaire with no ads',
  music: { style: 'cardTable', key: 'F', bpm: 116 },
  caption: `Classic Klondike solitaire ${WHERE}, with no ads and a new daily deal. Free at zolvery.com #solitaire #cardgames #klondike`,
  end: 'A new deal every day.',
  takes: {
    a: deal(23, 16, { n: 7, drags: 3 }),
    b: deal(3, 64, { n: 7, gap: 0.45 }),
    c: deal(12, -2, { gap: 0.35, finish: true }),
  },
  shots: [
    { take: 'a', from: 0, to: 'end', dur: 4.2, cap: 'Drag a whole run at once' },
    { take: 'b', from: 0, to: 'end', dur: 3.6, cap: 'Or tap a card to send it home' },
    { take: 'c', from: 0, to: 'won+0.8', dur: 5, cap: 'Every deal can be won' },
  ],
});

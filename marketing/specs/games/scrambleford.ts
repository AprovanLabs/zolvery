import { video, type Take } from 'kit';
import { order, scores, type Order } from 'repo/games/scrambleford/rules';

const cell = (i: number) => `[data-cell="${i}"]`;

/** Every order the bot gave in the turn that starts at move `at`. */
function turnAt(r: any, at: number) {
  const orders: Order[] = [];
  for (let j = at; j < r.log.length && r.log[j].seat === 0; j++) orders.push(...(r.log[j].move[1]?.orders ?? []));
  return orders;
}

/** Plays some of the orders of one turn by hand, then optionally lets the rival answer. */
function turn(seed: number, at: number, pick: number[], o: { reply?: any[]; gap?: number; tail?: number; span?: number } = {}): Take {
  let t: ReturnType<typeof turnAt>;
  return {
    open: { seed, level: 'easy', speed: 'brisk', w: 520, h: 900, dpr: 3, css: '.z-board.sf{padding:10px!important;--z-beside-gap:12px!important}.sf .sf-hint,.sf-bar,.sf-tray,.sf-controls{display:none!important}' },
    async prepare(s, op) {
      const r = await s.play(await s.start(op), undefined, 200);
      t = turnAt(r, at);
      return { replay: r.log.slice(0, at), hold: true };
    },
    async setup(c) {
      await c.skip(1200, 100);
      // Close in on the part of the map where these orders happen.
      const map = await c.box('.sf-map');
      const used = await c.bounds(pick.flatMap((i) => [t[i].from, t[i].to, t[i].hit]).filter((i) => i !== undefined).map((i) => cell(i!)), 0);
      const side = (map.width * (o.span ?? 7)) / 10;
      const tile = map.width / 10;
      const fit = (mid: number, lo: number, len: number) => Math.max(lo, Math.min(lo + len - side, lo + Math.round((mid - side / 2 - lo) / tile) * tile));
      c.setClip({ x: fit(used.x + used.width / 2, map.x, map.width), y: fit(used.y + used.height / 2, map.y, map.height), width: side, height: side });
    },
    async play(c) {
      await c.rec(0.3);
      for (const [k, i] of pick.entries()) {
        const { from, to, hit } = t[i];
        await c.click(cell(from));
        await c.rec(0.4);
        c.mark('m' + k);
        if (to !== undefined) {
          await c.click(cell(to));
          await c.rec(hit !== undefined ? 0.55 : (o.gap ?? 0.9));
        }
        if (hit !== undefined) {
          await c.click(cell(hit));
          await c.rec(o.gap ?? 0.9);
        }
      }
      if (o.reply) {
        await c.move(['end']);
        await c.rec(0.3);
        for (const mv of o.reply) {
          c.mark('reply');
          await c.bot(mv);
          await c.rec(0.6);
        }
      }
      await c.rec(o.tail ?? 0.5);
    },
  };
}

async function search(s: any, seeds: number, score: (ev: any[], st: any, r: any) => number) {
  const out: any[] = [];
  for (let seed = 1; seed <= seeds; seed++) {
    const r = await s.play(await s.start({ seed, level: 'easy' }), undefined, 200);
    if (r.match.result?.winners?.[0] !== 0) continue;
    r.log.forEach((l: any, i: number) => {
      if (l.seat || (i && !r.log[i - 1].seat)) return;
      const st = structuredClone(r.hist[i].state), was = scores(st);
      const ev = turnAt(r, i).map((o) => { order(st, 0, o); return { ...st.news, o }; });
      const v = score(ev, r.hist[i].state, r);
      if (v > 0) out.push([v, seed, i, was.join('-'), ev.map((e) => (e.took ? 'T' : '') + (e.loot ? 'L' : '') + (e.did === 'hit' ? (e.felled ? 'K' : 'h') : '') + (e.holds ? 'H' : '') || '.').join(' ')]);
    });
  }
  out.sort((a, b) => b[0] - a[0]);
  for (const x of out.slice(0, 10)) console.log(x.join(' | '));
}

export default video({
  hook: 'Push back the clouds and claim villages',
  caption: 'Explore a hidden map, grow your towns, and raise a band to take towns from your rivals.',
  takes: {
    a: turn(77, 4, [0, 1, 2], { gap: 1, span: 7 }),
    b: turn(6, 37, [1, 2], { reply: [['end']], gap: 0.8, tail: 0.8, span: 6 }),
    c: turn(89, 16, [1, 5], { reply: [['end']], gap: 0.9, tail: 0.8, span: 6 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'Walk into a grey village to claim it' },
    { take: 'b', from: 0.1, to: 'end', cap: "Hold a rival's town a turn to take it" },
    { take: 'c', from: 0.1, to: 'end', cap: 'Take their last town to win' },
  ],
  find: {
    explore: (s) => search(s, 100, (ev, st) => (st.round >= 2 && st.round <= 4 && ev.some((e) => e.took) ? 1 + ev.filter((e) => e.loot).length : 0)),
    siege: (s) => search(s, 40, (ev, st) => (ev.some((e) => e.holds && e.felled) ? Math.max(0, 10 - Math.abs(scores(st)[0] - scores(st)[1])) : 0)),
    last: (s) => search(s, 100, (ev, st, r) => (r.match.result.label === 'Last band standing' && r.match.state.round === st.round + 1 && ev.some((e) => e.holds) ? 1 + ev.filter((e) => e.felled).length : 0)),
  },
});

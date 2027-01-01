import { video, type Cap, type Take } from 'kit';
import { bank, scoreOf, type Round } from 'repo/games/hunchmates/rules';

const idOf = (t: string) => { for (let i = 0; i < bank.size; i++) if (bank.text(i) === t) return i; throw new Error('no prompt ' + t); };
const DECK = ['Where would you have a picnic?', 'Where does the ghost live?', 'Where did the pirate stash the gold?', 'Where should we meet if we get lost?', 'Where would a dragon keep its hoard?'].map(idOf);
const OFF = [[0, 0], [26, 14], [-22, 18], [8, -24]];
const cl = (v: number) => Math.max(30, Math.min(570, Math.round(v)));
const near = (r: Round, k: number, seat: number, w = 1) => { const [x, y] = r.map.spots[k].at; return [cl(x + OFF[seat][0] * w), cl(y + OFF[seat][1] * w)]; };

async function tapAt(c: Cap, [x, y]: number[]) {
  const b = await c.box('.h-over');
  const X = b.x + (x / 600) * b.width, Y = b.y + (y / 600) * b.height;
  c.tap(X, Y);
  await c.page.mouse.click(X, Y); await c.page.mouse.move(1, 1); await c.settle();
}

/** Round `n` of five. `picks` gives the place each seat pins. */
function round(n: number, picks: number[], hesitate: boolean, tail: number, lead = false): Take {
  let r: Round, last: any;
  return {
    open: { seed: 5, count: 4, w: 440, h: 760, dpr: 2.3, speed: 'brisk', hold: true, settings: { rounds: '5' },
      css: '.z-board{padding:12px!important;box-sizing:border-box;min-height:0!important;height:auto!important;justify-content:flex-start!important;gap:12px!important}.z-actions,.h-back{display:none!important}.z-controls{min-height:0!important;height:44px!important}.hunch:not(:has(.h-map[data-shown])) .z-controls{visibility:hidden}' },
    async prepare(s, o) {
      const patch = { deck: DECK };
      let m = await s.start(o);
      m = { ...m, state: { ...m.state, ...patch } };
      const replay: any[] = [];
      for (let k = 0; k < n; k++) {
        // Earlier rounds leave the team just short of the target.
        let w = 1.5;
        const pts = (w: number) => scoreOf([0, 1, 2, 3].map((q) => near(m.state.now, 0, q, w)) as any);
        while (w < 14 && pts(w) > [6, 6, 7, 6][k]) w += 0.25;
        for (const seat of [1, 2, 3, 0]) {
        const move = ['pin', near(m.state.now, 0, seat, w)];
        m = await s.move(m, move, seat); replay.push({ seat, move });
      }}
      if (picks[0] < 0) picks = picks.map(() => Math.max(0, m.state.now.map.spots.findIndex((q: any) => q.kind === 'cave')));
      if (lead) last = replay.pop();
      for (const seat of [1, 2, 3]) if (!lead) replay.push({ seat, move: ['pin', near(m.state.now, picks[seat], seat)] });
      r = m.state.now;
      return { patch, replay };
    },
    async setup(c) { await c.skip(800, 100); await c.around(['.z-stats', '.z-controls'], 10, 0, true); },
    async play(c) {
      if (lead) {
        await c.move(last.move); await c.skip(1500, 100);
        await c.rec(0.7);
        await c.key('Enter');
        await c.rec(0.8);
      } else await c.rec(0.6);
      if (hesitate) { await tapAt(c, near(r, 1, 1, 0.5)); await c.rec(0.7); }
      await tapAt(c, near(r, picks[0], 0));
      await c.rec(0.8);
      if (lead) for (const seat of [1, 2, 3]) await c.bot(['pin', near(r, picks[seat], seat)]);
      await c.move(['pin', near(r, picks[0], 0)]);
      c.mark('shown');
      await c.rec(tail);
    },
  };
}

export default video({
  hook: 'Where would your friends hide the gold?',
  caption: 'Secretly pin the spot on the map you expect everyone else to choose. A team game for 2 to 8 players.',
  takes: {
    a: round(2, [-1, 0, 0, 0], false, 2.0, true),
    b: round(3, [0, 0, 1, 2], false, 2.1),
    c: round(4, [0, 0, 0, 0], true, 2.3),
  },
  parts: [
    { take: 'a', from: 0.2, to: 'end', cap: 'Pin the spot you think others will pick' },
    { take: 'b', from: 0.2, to: 'end', cap: 'Scattered pins score fewer points' },
    { take: 'c', from: 0.2, to: 'end', cap: 'Pass 30 points to win as a team' },
  ],
});

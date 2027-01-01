import { video, type Take } from 'kit';
import * as R from 'repo/games/regift-parade/party';

/** Shows the present and the three guests it concerns, with larger icons. */
const close = (hide: number) => `.z-stats,.r-spare,.r-row li:nth-child(${hide + 1}){display:none!important}
.r-queue{justify-content:center}
.r-queue li.r-empty{visibility:hidden}
.r-queue li[data-now]{font-size:22px;margin:0}
.r-queue li[data-now] .r-art{width:40px;height:40px}
.r-row{gap:12px}
.r-guest{padding:8px 8px;gap:8px}
.r-who{gap:5px}
.r-who>b{font-size:17px}
.r-taste{gap:8px;margin-left:0}
.r-taste span{font-size:18px;gap:3px}
.r-taste i{display:none}
.r-taste .r-art{width:42px;height:42px}
.r-held{width:84px;height:58px;font-size:22px}
.r-held .r-art{width:38px;height:38px}`;

/** Hands out every present but the last, then previews and gives that one with guest `hide` left out. */
function party(seed: number, hide: number): Take {
  let st: any;
  return {
    open: { seed, settings: { level: 'easy' }, w: 360, h: 800, room: 500, dpr: 3, speed: 'normal', css: close(hide) },
    async prepare(s, o) {
      st = (await s.start(o)).state;
      return { replay: st.best.slice(0, -1).map((i: number) => ({ seat: 0, move: ['give', i] })) };
    },
    async setup(c) { await c.skip(600); await c.around(['.r-queue', '.r-row'], 10); },
    async play(c) {
      const g = c.loc('.r-guest').nth(st.best.at(-1));
      await c.rec(0.25);
      await c.click(g);
      c.cue('knockLight', 0.6);
      await c.rec(1.2);
      await c.click(g);
      await c.rec(1.7);
      if ((await c.state()).picks.length !== st.gifts.length) throw new Error('the present was not given');
    },
  };
}

export default video({
  hook: 'Guests pass their old present down one seat',
  caption: 'Hand a guest a present and they pass their old one down the row. Only the presents held at the end count.',
  takes: { a: party(215, 3), b: party(7, 0) },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'Give the book to Ada or Finn?', cap: 'Ada, so Nell gets the candle she loves' },
    { take: 'b', from: 0, to: 'end', head: 'Old presents slide down to the next guest', say: 'Teapot for Milo or for Gus?', cap: 'Milo, since the old teapot reaches Gus' },
  ],
  find: {
    // Last presents with one clearly best guest near the top of the row.
    async last(s) {
      for (let seed = 1; seed <= 100; seed++) {
        const st = (await s.start({ seed, settings: { level: 'easy' } })).state;
        const t = st.gifts.length - 1, now = R.after(st, st.best.slice(0, -1));
        const sc = st.guests.map((_: any, i: number) => R.cheer(st, R.hand(now.held, t, i).held));
        const top = Math.max(...sc), i = sc.indexOf(top), second = [...sc].sort((a, b) => b - a)[1];
        if (top - second < 2 || i > 1 || i !== st.best[t] || top - now.score < 4) continue;
        const end = R.hand(now.held, t, i).held;
        const k = (g: number) => R.KINDS[st.gifts[g]];
        const lovers = st.guests.flatMap((g: any, j: number) => (g.love === st.gifts[t] ? [R.NAMES[g.name]] : []));
        console.log(seed, k(t), 'to', R.NAMES[st.guests[i].name], i, `${now.score}->${top}`, 'next', second, 'lovers', lovers.join(','), '|', end.map((g, j) => `${R.NAMES[st.guests[j].name]}:${k(g)}${R.worth(st, j, g)}`).join(' '));
      }
    },
  },
});

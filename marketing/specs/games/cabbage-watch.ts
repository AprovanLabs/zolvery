import { video, type Take, type Cap } from 'kit';
import { acts, stand } from 'repo/games/cabbage-watch/garden';

/** Sets up an easy garden with one move left. `pnpm marketing tool find cabbage1` finds seeds. */
function garden(seed: number): Take {
  let st: any, a: any[];
  const act = async (c: Cap, k: number, live: boolean) => {
    const cells = c.loc('[data-cell]');
    const [who, dest, goat] = a[k];
    const s = stand(st, a.slice(0, k));
    const tap = async (i: number, t: number) => { await c.click(cells.nth(i), { mark: live }); await (live ? c.rec(t) : c.skip(t * 1000)); };
    await tap(s.gardeners[who], 0.55);
    if (dest !== s.gardeners[who]) await tap(dest, 0.7);
    if (goat >= 0) { if (live) c.mark('nudge'); await tap(s.goats[goat], 0.6); }
    await c.key('Escape');
    await c.fev(() => (document.activeElement as any)?.blur?.());
  };
  return {
    open: { seed, settings: { level: 'easy' }, w: 460, h: 640, dpr: 2.4, speed: 'normal' },
    async setup(c) {
      st = await c.state(); a = acts(st.solution);
      for (let k = 0; k < a.length - 1; k++) await act(c, k, false);
      await c.skip(800);
      await c.fit('.z-cells', 10);
    },
    async play(c) {
      await c.rec(0.3);
      c.mark('go');
      await act(c, a.length - 1, true);
      await c.rec(0.3);
      c.mark('charge');
      await c.key('g');
      await c.rec(3.0);
    },
  };
}

export default video({
  format: 'playalong',
  hook: 'One move saves both cabbages',
  music: { style: 'tiptoe', key: 'A', bpm: 108 },
  caption: 'Did you spot it before the timer ran out? Cabbage Watch is a daily puzzle about keeping goats out of the garden. Free at zolvery.com #puzzlegame #dailypuzzle #cozygames',
  end: 'A new garden every day.',
  takes: { a: garden(213), b: garden(154) },
  shots: [
    { take: 'a', from: 0, think: 4, say: 'Where does the gardener go?' },
    { take: 'a', from: 'go-0.1', to: 'end', dur: 4.4, cap: [['charge-0.2', 'Goat 2 stops, then blocks goat 4']] },
    { take: 'b', from: 0, think: 3, head: 'This time, push a goat', say: 'Which goat needs a nudge?' },
    { take: 'b', from: 'go-0.1', to: 'end', dur: 4.8, cap: [['nudge', 'Goat 2 stays put and blocks goat 3']] },
  ],
});

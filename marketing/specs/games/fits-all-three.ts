import { video, type Cap } from 'kit';

const content = [
  'ice: iceberg, ice cube, dry ice',
  'door: doorbell, trapdoor, doorknob',
  'cake: pancake, cakewalk, cake batter',
  'life: shelf life, life jacket, lifeguard',
  'sweet: sweet dreams, sweet tooth, bittersweet',
].join('; ');
const LEN = 4.8;

async function guess(c: Cap, w: string, pace = 0.26) {
  const was = JSON.stringify(await c.state());
  for (const l of w) { await c.click(`.z-key[aria-label="${l.toUpperCase()}"]`); await c.rec(pace); }
  await c.rec(0.3);
  await c.click('.z-key[data-primary]');
  if (!(await c.until(async () => JSON.stringify(await c.state()) !== was, 3000))) throw new Error(`${w} not sent`);
}
const fill = async (c: Cap, k: string) => { const left = LEN - (c.n - c.marks[k]) / 30; if (left > 0) await c.rec(left); };

export default video({
  hook: 'Which word goes with all three clues?',
  caption: 'LIGHT, WALK, and FULL all pair with MOON. The dashed boxes show which side the answer goes on.',
  takes: {
    main: {
      open: { content, daily: true, patch: { at: 2, done: [{ points: 3 }, { points: 3 }] }, w: 400, h: 700, dpr: 2.4, speed: 'normal', css: '.fits.z-board{padding:12px!important;gap:10px!important;min-height:0!important;justify-content:flex-start!important}.z-controls:has([data-tool]){display:none!important}.z-controls{min-height:0!important}.z-controls .z-toolbar,.z-status:not([data-tone]){visibility:hidden!important}' },
      async setup(c) {
        await c.skip(600);
        c.setClip(await c.between('.z-stats', '.z-keys', 12, true));
      },
      async play(c) {
        await c.rec(0.2);
        c.mark('s0');
        await c.rec(0.4);
        await guess(c, 'cake', 0.35);
        await fill(c, 's0');

        await c.move(['next']);
        await c.skip(500);
        c.mark('s1');
        await c.rec(0.2);
        await guess(c, 'boat', 0.22);
        await c.rec(0.9);
        await guess(c, 'ife', 0.24);
        await fill(c, 's1');

        await c.move(['next']);
        await c.skip(500);
        c.mark('s2');
        await c.rec(0.3);
        await guess(c, 'sweet', 0.3);
        if (!(await c.over())) throw new Error('game not over');
        await fill(c, 's2');
      },
    },
  },
  parts: [
    { from: 's0', to: 's1', cap: 'CAKE turns PAN into PANCAKE' },
    { from: 's1', to: 's2', cap: 'A wrong guess gives away a letter', cut: true },
    { from: 's2', to: 'end', cut: true, cap: 'SWEET ends the game with 14 points' },
  ],
});

import { readFileSync } from 'node:fs';
import { video, type Take, REPO } from 'kit';

const data = (f: string) => JSON.parse(readFileSync(`${REPO}/games/mark-the-map/data/${f}.json`, 'utf8'));
const place = (region: string, name: string) => {
  const p = data(`regions/${region}`).find((q: any) => q.name === name);
  if (!p) throw new Error(`no place ${name} in ${region}`);
  return p;
};

/** Asks for one place, then drops a pin `off` degrees away from it. */
function round(region: string, name: string, off: [number, number]): Take {
  const p = place(region, name), m = data(`maps/${region}`);
  const filler = data(`regions/${region}`).filter((q: any) => q.name !== name).slice(0, 4);
  let at = { x: 0, y: 0 };
  return {
    open: { content: [p, ...filler], w: 460, h: 640, dpr: 2.4, speed: 'normal', css: '.markmap{gap:8px!important;justify-content:flex-start!important}.z-stats,.z-map-zoom,.m-fact,.m-below .z-toolbar{display:none!important}.m-below,.m-below .z-status{display:none!important}.markmap .m-ask{min-height:60px!important}' },
    async setup(c) {
      await c.until(() => c.loc('.z-map-land').count(), 5000);
      await c.skip(800);
      await c.around(['.m-ask', '.m-map'], 12);
      const b = await c.box('.z-map > svg');
      const px = (lat: number, lon: number) => ({ x: b.x + (((lon - m.west) * m.kx) / m.width) * b.width, y: b.y + (((m.north - lat) * m.ky) / m.height) * b.height });
      at = px(p.lat + off[0], p.lon + off[1]);
    },
    async play(c) {
      await c.rec(0.3);
      c.mark('pin');
      c.tap(at.x, at.y);
      await c.page.mouse.click(at.x, at.y);
      await c.page.mouse.move(1, 1);
      c.cue('place', 0.9);
      await c.rec(0.6);
      c.mark('show');
      await c.loc('.m-below button').first().evaluate((e: any) => e.click());
      await c.settle();
      c.cue('whoosh', 0.5);
      await c.rec(2.6);
      const got = (await c.state()).done[0];
      if (!got) throw new Error('the guess was not marked');
      console.log(name, got.km, 'km', got.points, 'points');
    },
  };
}

export default video({
  format: 'playalong',
  hook: 'Can you find Mount Rushmore?',
  music: { style: 'postcard', key: 'G', bpm: 108 },
  caption: 'How close did you get? Mark the Map gives you five new places every day. Free at zolvery.com #geography #maps #geographytok',
  end: 'Five new places every day.',
  takes: {
    a: round('usa', 'Mount Rushmore', [0.5, 0.9]),
    b: round('europe', 'Venice', [-0.3, -0.5]),
  },
  shots: [
    { take: 'a', from: 0, think: 4, say: 'Pick your spot on the map' },
    { take: 'a', from: 'pin-0.1', to: 'end', dur: 3.6, cap: [['show', 'In western South Dakota']] },
    { take: 'b', from: 0, think: 3, head: 'Now try Venice', say: 'Three seconds this time' },
    { take: 'b', from: 'pin-0.1', to: 'end', dur: 3.6, cap: [['show', 'At the top of the Adriatic Sea']] },
  ],
});

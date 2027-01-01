import { video, WHERE, type Take } from 'kit';

/** Finds a goal in a seeded match and records the seconds before it. */
function goal(seed: number, seek: any, lead = 2.4): Take {
  let found: any;
  return {
    open: { w: 480, h: 860, dpr: 2.4, autopilot: 'hard', level: 'easy', seed, seek: { lead, min: 8, within: [420, 1000], ...seek } },
    async setup(c) {
      found = await c.ev(() => (window as any).cap.found);
      await c.click(c.btn('Start'), { mark: false });
      await c.until(() => c.loc('.z-arena[data-live]').count());
      await c.fit('.z-arena-svg', 6);
    },
    async play(c) { await c.rec(found.lead); c.mark('score'); await c.rec(1.3); },
  };
}

// The full rink is tall, so show the end Maya attacks.
const view = { from: 0.1, to: 'end', crop: [0, 0, 1, 0.68] as [number, number, number, number] };

export default video({
  format: 'highlights',
  hook: `Hockey ${WHERE}`,
  music: { style: 'gameDay', key: 'D', bpm: 124 },
  caption: 'Pass it across and shoot. Up to six people can play one game of Hockey online. Free at zolvery.com #hockey #sportsgames #browsergames',
  end: 'Up to six people can play online.',
  takes: {
    a: goal(6, { min: 28 }),
    b: goal(9, { call: 'quick' }),
    c: goal(2, { min: 30 }),
  },
  shots: [
    { take: 'a', ...view, dur: 3.6, cap: 'Line up a shot and beat the goalie' },
    { take: 'b', ...view, dur: 3.6, cap: 'Shoot off the pass for a one-timer' },
    { take: 'c', ...view, dur: 3.6, cap: 'First to five goals wins' },
  ],
});

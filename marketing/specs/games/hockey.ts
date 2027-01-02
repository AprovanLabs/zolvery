import { video, score } from 'kit';

/** A goal in a seeded match. `pnpm marketing tool find hockey` lists them. */
const goal = (seed: number, seek: any) => score({ open: { seed, dpr: 2.4 }, seek: { within: [420, 1000], ...seek }, lead: 3 });

// The full rink is tall, so show the end Maya attacks.
const view = { from: 0.2, to: 'end', crop: [0, 0, 1, 0.68] as [number, number, number, number] };

export default video({
  hook: 'Pass across the ice and beat the goalie',
  caption: 'Three on three hockey. Up to six people can play one game online.',
  takes: {
    a: goal(6, { min: 28 }),
    b: goal(9, { call: 'quick' }),
    c: goal(2, { min: 30 }),
  },
  parts: [
    { take: 'a', ...view, cap: 'Shots aim for the open side of the net' },
    { take: 'b', ...view, cap: 'Shoot off the pass for a one-timer' },
    { take: 'c', ...view, cap: 'First to five goals wins' },
  ],
  find: {
    // Goals where play stayed in the attacking end.
    async goals(s) {
      const rate = s.m.realtime.rate, back = Math.round((2.4 * rate) / 15);
      for (let seed = 1; seed <= 12; seed++) {
        let r = await s.start({ seed, level: 'easy' });
        const hist = [r];
        for (let i = 0; i < 800 && !r.result; i++) {
          const nx = await s.rules.call('advance', { match: r, inputs: Array.from({ length: 15 }, () => []), bots: ['hard', 'easy'] });
          if (nx.state.scores[0] > r.state.scores[0]) console.log(seed, (nx.step / rate).toFixed(1), nx.state.call, 'minx', Math.min(...hist.slice(-back).map((h) => h.state.ball.x)).toFixed(0), nx.state.scores.join('-'));
          r = nx; hist.push(r);
        }
      }
    },
  },
});

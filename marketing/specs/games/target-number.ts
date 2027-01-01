import { video, type Cap, type Take } from 'kit';
import * as T from 'repo/games/target-number/sums';

const NAMES = { '+': 'Add', '-': 'Subtract', '*': 'Multiply', '/': 'Divide' };

/**
 * The game swaps the board for a scorecard the moment the last step lands.
 * This keeps the board up and gives the solved number the green the game defines for it.
 */
async function keepBoard(c: Cap) {
  await c.ev(() => {
    const host = (window as any).cap.host, get = host.get;
    let raw: any, shown: any;
    host.get = () => {
      const r = get();
      if (r !== raw) { raw = r; shown = { ...r, result: null }; }
      return shown;
    };
  });
  await c.fev(() => {
    new MutationObserver(() => {
      for (const e of document.querySelectorAll('[data-tone="bad"]')) e.setAttribute('data-tone', 'good');
    }).observe(document.body, { subtree: true, childList: true, attributes: true });
  });
}

/** Reaches the last target with three numbers left, then taps out the last two steps. */
function target(seed: number, level: string): Take {
  let st: any;
  return {
    open: { seed, settings: { level }, w: 420, h: 760, room: 500, dpr: 2.6, speed: 'normal' },
    async prepare(s, o) {
      st = (await s.start(o)).state;
      return { replay: [{ seat: 0, move: ['step', [[0, st.solution.slice(0, -2)]]] }] };
    },
    async setup(c) { await c.skip(600); await c.around(['.n-goal', '.n-work'], 10); },
    async play(c) {
      await c.rec(0.2);
      for (const [k, [a, op, b]] of (st.solution.slice(-2) as T.Step[]).entries()) {
        await c.click(c.loc(`[data-cell="${a}"]`));
        await c.rec(0.35);
        await c.click(c.btn(NAMES[op]));
        await c.rec(0.35);
        if (k === 1) await keepBoard(c);
        await c.click(c.loc(`[data-cell="${b}"]`));
        if (k) c.cue('win', 0.8);
        await c.rec(k ? 1.4 : 0.6);
      }
    },
  };
}

export default video({
  hook: 'Use all three numbers to make 44',
  caption: 'Add, subtract, multiply, and divide four numbers until the one left equals the target.',
  takes: { a: target(5, 'medium'), b: target(34, 'easy') },
  parts: [
    { take: 'a', from: 0, to: 'end', say: 'How do 7, 5, and 7 make 44?', cap: '7 × 7 is 49, and 5 less is 44' },
    { take: 'b', from: 0, to: 'end', head: 'Use all of 7, 4, and 9 to make 35', say: 'What do you work out first?', cap: '9 − 4 makes 5, and 5 × 7 is 35' },
  ],
  find: {
    async last(s, level = 'easy') {
      for (let seed = 1; seed <= 40; seed++) {
        const st = (await s.start({ seed, settings: { level } })).state;
        const { numbers, target } = st.rounds[2], steps = st.solution.slice(6);
        console.log(seed, target, T.places(numbers, steps.slice(0, 1)).filter(Boolean).join(' '), '|', T.written(numbers, steps).lines.slice(1).join(', '));
      }
    },
  },
});

import { video, type Cap } from 'kit';
import { paced, tap } from './shared/paced';
import { countLots } from 'zolvery';
import { choices, landing } from 'repo/games/bul/road';

const cell = (k: number) => { const row = Math.floor(k / 4), col = row % 2 ? 3 - (k % 4) : k % 4; return (2 - row) * 4 + col; };
const L = (m: any) => m.b.last;
const hit = (m: any) => L(m).to < 11 && L(m).foes > 0;
const off = (m: any) => L(m).to === 11 && L(m).foes > 0;
const on = (s: any) => s.road.filter(Boolean).length;
const clean = (ms: any[]) => ms[0].seat === 0 && ms.every((m) => !m.b.passed.length);

const GAME = {
  open: { w: 460, h: 640, css: '.z-dice-foot,.z-status{display:none!important}.z-board{gap:16px!important}' },
  crop: ['.z-seats', '.bul-road', '.z-dice-row'],
  act(c: Cap, m: any) {
    const by = countLots(m.a.dice), open = choices(m.a, 0, by), { from, to } = L(m);
    const clear = !open.includes(to) && open.filter((f) => landing(m.a, 0, f, by) === to).length === 1;
    return tap(c, cell(clear ? to : from));
  },
};
const { shot, search } = paced(GAME as any);

export default video({
  hook: 'A Maya race played with corn kernels',
  caption: 'Bul is a traditional game of Maya peoples in Belize and Guatemala.',
  takes: { a: shot(14, 12, 4), b: shot(45, 22, 4), c: shot(37, -3, 3) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Carry off every rival you land on' },
    { take: 'b', from: 0, to: 'end', cap: 'Catch its captor to rescue your piece' },
    { take: 'c', from: 0, to: 'end', cap: 'Capture all five to win' },
  ],
  find: {
    best: (s) => search(s, {
      a: [4, (ms) => clean(ms) && hit(ms[0]) && !L(ms[0]).friends && !hit(ms[1]) && !hit(ms[3]) && on(ms[0].a) >= 3 && on(ms[0].a) + (off(ms[2]) ? 6 : 0) + (L(ms[0]).to - L(ms[0]).from) / 2],
      b: [4, (ms) => clean(ms) && hit(ms[0]) && L(ms[0]).friends >= 1 && !hit(ms[1]) && !hit(ms[3]) && L(ms[0]).friends * 5 + on(ms[0].a) + (hit(ms[2]) || off(ms[2]) ? 3 : 0)],
      end: [3, (ms) => clean(ms) && ms[2].seat === 0 && hit(ms[2]) && (hit(ms[0]) ? 5 : off(ms[0]) ? 4 : 0) + L(ms[2]).foes + on(ms[0].a)],
    }, 60),
  },
});

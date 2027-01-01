import { video, type Cap } from 'kit';
import { paced, tap, press } from './shared/paced';
import { leader, order, placeOf } from 'repo/games/cairn-call/rules';

const slides = (ms: any[]) => ms.every((m) => m.mv[0] === 'slide');
const won = (r: any) => r.match.result?.winners?.[0] === 0 && placeOf(r.match.state, r.match.state.calls[0].stone) === 0;

const course = { crop: ['.z-seats', '.cc-course'], act: (c: Cap, m: any) => tap(c, `[data-piece="stone${m.b.last.stone}"]`) };

const GAME = {
  open: { settings: { rounds: '1' }, speed: 'fast', w: 480, h: 700, css: '.z-bar,.cc-status,.cc-next{display:none!important}' },
  crop: ['.z-seats', '.cc-course', '.cc-desk'],
  async act(c: Cap, m: any) {
    if (m.mv[0] === 'call') { await press(c, c.loc('.cc-call').nth(m.mv[1]), 0.45); return tap(c, c.loc('.cc-call').nth(m.mv[1])); }
    const p = await c.mid(c.loc('.cc-move').nth(m.a.offer[m.mv[1]][0]));
    await c.page.mouse.move(p.x - 2, p.y); await c.page.mouse.move(p.x, p.y); await c.settle();
    await c.rec(0.45);
    c.tap(p.x, p.y);
    await c.page.mouse.move(1, 1);
  },
};
const { shot, search } = paced(GAME as any);

export default video({
  hook: 'Pick the winning stone, then push it ahead',
  caption: 'Nobody owns a stone in this race for up to four players, so anyone can move the one you picked.',
  takes: { a: shot(66, 4, 3, { open: { w: 360, h: 640, css: '.z-bar,.cc-status,.cc-next,.cc-lower{display:none!important}' }, setup: async (c) => { const b = await c.bounds(['.cc-course', '.cc-desk'], 10); const cut = Math.round(b.height * 0.36); c.setClip({ ...b, y: b.y + cut, height: b.height - cut }); }, act: (c, m) => m.mv[0] === 'call' ? GAME.act(c, m) : course.act(c, m) }), b: shot(84, 12, 3, course), c: shot(90, -3, 3, course) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Call a winner early for more points' },
    { take: 'b', from: 0, to: 'end', cap: 'Move a stone to carry those on top' },
    { take: 'c', from: 0, to: 'end', cap: 'Get your pick to the flag first' },
  ],
  find: {
    best: (s) => search(s, {
      a: [3, (ms, r) => won(r) && ms[0].seat === 0 && ms[0].mv[0] === 'call' && ms[0].a.moves >= 3 && leader(ms[2].b) <= 5 && ms[0].b.last.worth >= 8 && ms[1].mv[0] === 'slide' && ms[0].a.moves + (ms[1].b.last.stone === ms[0].mv[1] ? 5 : 0)],
      b: [3, (ms, r) => won(r) && ms[0].seat === 0 && slides(ms) && ms[0].a.calls[0] && ms[0].b.last.load.includes(ms[0].a.calls[0].stone) && ms[0].b.last.load.length * 5 + (ms[0].b.last.to - ms[0].b.last.from) + leader(ms[0].a) / 3],
      end: [3, (ms, r) => won(r) && ms[0].seat === 0 && ms[2].seat === 0 && slides(ms) && order(ms[0].a).slice(0, 3).reduce((n, k) => n + ms[0].a.at[k], 0) + (placeOf(ms[0].a, ms[0].a.calls[0].stone) > 0 ? 6 : 0)],
    }, 150),
  },
});

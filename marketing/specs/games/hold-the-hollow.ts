import { video, type Cap } from 'kit';
import { paced, type M, tap } from './shared/paced';

const open = { count: 1, settings: { level: 'easy', tips: false }, w: 460, h: 760, css: '.hh-hint,.hh-controls,.z-reference{display:none!important}' };
const melted = (m: any) => m.b.melted - m.a.melted;
const shields = (m: any) => m.b.shield.reduce((x: number, y: number) => x + y, 0) - m.a.shield.reduce((x: number, y: number) => x + y, 0);
const is = (m: any, k: string) => m.mv[0] === k;

async function act(c: Cap, m: any, hand = true) {
  if (is(m, 'walk')) return tap(c, m.mv[1]);
  if (!is(m, 'play')) return;
  const card = c.loc(`[data-card="${m.mv[1].card}"]`).first();
  if (await card.count()) { await c.click(card, { mark: hand, dom: !hand }); await c.rec(0.35); }
  if (m.mv[1].at !== undefined) await tap(c, m.mv[1].at);
}

const GAME = {
  open,
  crop: ['.z-stats', '.hh-map', '.hh-hand'],
  len: 5,
  w: (m: any) => (is(m, 'play') ? 1.5 : is(m, 'end') ? 1.3 : 0.8),
  act: (c: Cap, m: any) => act(c, m),
  // Plays each step of the bot's joined moves on its own.
  async script(s: any, seed: number) {
    let match = await s.start({ ...open, seed });
    const log: any[] = [], hist = [match];
    const go = async (mv: any) => { match = await s.move(match, mv, 0); log.push({ seat: 0, move: mv }); hist.push(match); };
    await go(['pick', 'flint']);
    while (!match.result && log.length < 120) {
      const mv = await s.bot(match, 0);
      if (mv[0] !== 'combo') { await go(mv); continue; }
      for (const k of ['learn', 'walk', 'play']) if (mv[1][k] !== undefined && !match.result) await go([k, mv[1][k]]);
      if (mv[1].end && !match.result) await go(['end']);
    }
    return { match, log, hist };
  },
};
const { match, shot, search } = paced(GAME as any);

const map = { crop: ['.z-stats', '.hh-map'], act: (c: Cap, m: M) => act(c, m, false) };

export default video({
  hook: 'Keep the frost away from the cottages',
  caption: 'Hold off the frost alone or with up to two friends. Each keeper brings their own cards.',
  takes: { a: shot(81, 13, 3), b: shot(24, 12, 3, map), c: shot(111, -3, 3, map) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Spend embers on cards that melt frost' },
    { take: 'b', from: 0, to: 'end', cap: 'Shields stop the frost as it creeps in' },
    { take: 'c', from: 0, to: 'end', cap: 'Melt enough frost to bring the dawn' },
  ],
  find: {
    best: (s) => search(s, {
      a: [3, (ms) => ms[0].a.turns >= 1 && ms[0].a.turns <= 3 && is(ms[0], 'walk') && ms.slice(1).every((m) => is(m, 'play') && m.mv[1].at !== undefined && melted(m) > 0) && melted(ms[1]) + melted(ms[2])],
      b: [3, (ms) => is(ms[0], 'play') && ms[0].mv[1].at !== undefined && shields(ms[0]) > 0 && is(ms[2], 'end') && !is(ms[1], 'end') && ms[2].b.night?.blocked >= 3 && !ms[2].b.night.lost && ms[2].b.night.blocked],
      end: [3, (ms) => is(ms[2], 'play') && ms.every((m) => is(m, 'play') || is(m, 'walk')) && ms.reduce((n, m) => n + melted(m), 0) + melted(ms[2]) + (7 - ms[2].b.warmth)],
    }, 150),
  },
});

import { video, type Cap } from 'kit';
import { type Ev, type Shot, press, film, look } from './shared/cards';
import * as Y from 'repo/games/yacht-dice/sheet';

const box = (e: Ev, c: Cap) => c.loc('.y-sheet .y-row').nth(Y.categoryIndex(e.mv[1]));
const cfg = {
  open: { count: 2, auto: false }, seeds: 40, crop: ['.y-tray', '.y-sheet'], css: '.y-hint,.y-auto{display:none!important}',
  act: async (c: Cap, e: Ev) => {
    if (e.mv[0] === 'score') { if (e.mv[1] === 'fiveKind') await c.rec(0.8); return press(c, box(e, c), 0.5); }
    for (let i = 0; i < 5; i++) if (e.a.rolls && e.a.kept[i] !== e.b.kept[i]) await press(c, c.loc('.y-slot .z-die').nth(i), 0.22);
  },
  tap: (e: Ev, c: Cap) => c.loc('.y-actions .z-button').nth(e.mv[0] === 'score' ? 1 : 0),
  gap: (e: Ev) => (e.mv[0] === 'score' ? 1 : 0.8),
};
const shot = film(cfg);
const scored = (e: Ev, ...ids: string[]) => (!e.seat && e.mv[0] === 'score' && e.a.rolls >= 2 && ids.includes(e.mv[1]) ? e.b.last.points : 0);
const filled = (e: Ev) => Y.filled(e.a.sheets[0]);

const shots: Record<string, Shot> = {
  a: { back: 1, rate: (e) => (filled(e) >= 2 && filled(e) <= 8 ? scored(e, 'threes', 'fours', 'fives', 'sixes', 'threeKind') : 0) },
  b: { back: 1, rate: (e) => (filled(e) >= 5 && filled(e) <= 11 ? scored(e, 'largeStraight', 'fullHouse', 'fourKind') : 0) },
  c: { back: 1, tail: 0.6, rate: (e) => (filled(e) >= 3 ? scored(e, 'fiveKind') + (scored(e, 'fiveKind') ? e.a.dice[0] : 0) : 0) },
};

export default video({
  hook: 'Chase five of a kind with three rolls',
  caption: 'Fill fifteen boxes on your score sheet. There is a daily game where everyone rolls the same dice.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Keep the dice you want and roll again' },
    { take: 'b', cap: 'Fill each box on your sheet once' },
    { take: 'c', cap: 'Five of a kind scores 50' },
  ],
  find: { moments: look(cfg, shots) },
});

import { video } from 'kit';
import { type Ev, type Shot, look } from './shared/cards';
import { scene, takes } from './shared/staged-cards';

const cfg = {
  crop: ['.z-seats', '.v-side', '.v-table'], lead: 0.4,
  tap: (e: Ev) => `[aria-label="Your hand"] [data-card="${e.mv[1]}"]`,
  gap: (e: Ev) => (e.b.led ? 0.6 : 2.1),
};

/** Deals `mine` to me and the other ten cards to my rival, then plays `moves` in order. */
function duel(mine: number[], prizes: number[], moves: number[], skip: number, o: Partial<Shot> = {}) {
  const theirs = Array.from({ length: 20 }, (_, i) => i + 1).filter((c) => !mine.includes(c));
  return scene(() => ({ hands: [mine, theirs], prizes }), moves.map((c) => ['play', c]), { skip, ...o });
}

// Each pair of neighbors is split, so both hands add up to 105.
const shots: Record<string, Shot> = {
  // Win a prize and hand over the card that won it.
  a: duel([2, 3, 6, 7, 10, 11, 14, 15, 18, 19], [2, 4, 1, 5, 3, 6, 4, 5, 7, 6], [7, 9, 12, 14, 15, 4], 3, { gap: (e) => (e.b.led ? 0.5 : 1.9), tail: 0.2 }),
  // Let a small prize go, then spend the card it brought on a big one.
  b: duel([1, 4, 5, 8, 9, 12, 13, 16, 17, 20], [3, 4, 2, 1, 7, 4, 5, 6, 5, 6], [13, 14, 11, 12, 9, 10, 19, 1, 19, 6], 7, { gap: (e) => (e.b.led ? 0.5 : 1.9), tail: 0.2 }),
  // Take the last prize to pass 22.
  c: duel([2, 4, 5, 7, 10, 11, 13, 16, 18, 19], [2, 3, 4, 4, 5, 5, 6, 6, 1, 7],
    [11, 12, 9, 10, 16, 6, 15, 4, 18, 3, 17, 5, 19, 8, 14, 2, 7, 20, 16, 20], 17, { gap: (e) => (e.b.led ? 0.6 : 1.8), tail: 0.2 }),
};

export default video({
  hook: 'Win a prize and your rival gets your card',
  caption: 'Both hands are face up in this two-player card duel. Sometimes losing a small prize pays off later.',
  takes: takes(cfg, shots),
  parts: [
    { take: 'a', cap: 'The higher card takes the prize' },
    { take: 'b', cap: 'Give up 1 point to get their 19' },
    { take: 'c', to: 'm2+1.6', cap: 'Reach 22 points to win' },
  ],
  find: { moments: look(cfg, shots) },
});

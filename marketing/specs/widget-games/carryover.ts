import { widgetVideo, type MiniStep } from 'kit';

const last = (s: any) => s.done.at(-1);
const show = (e: MiniStep) => `${e.move[1]} ${e.a.scores}+${e.a.taken}>${e.mid.taken}>${e.b.taken}`;

export default widgetVideo({
  concept: 'friends',
  hook: 'The card you win with sets the next prize',
  caption: 'Win a trick with a ten and the next trick is worth ten points. Keep a hand going with a friend between errands.',
  caps: ['Win ten points with your ten', 'Now the next trick is worth ten too', 'Take that one in the app for the lead'],
  seed: 96, at: 4,
  tap: (e) => `.z-hand [data-card="${e.move[1]}"]`,
  find: {
    // Win with a ten, then take the ten points it set up.
    best: (g) => g.search(2, ([a, b]) => (a.move[1] === 'TC' || a.move[1] === 'TH' || a.move[1] === 'TS') && a.replies!.length === 2 && a.a.done.length >= 2 && a.a.done.length <= 4 && last(a.b).winner === 0 && last(b.b).winner === 0 && b.moves.length > 1 ? last(a.b).points + b.moves.length * 3 + (a.a.taken[0] < a.a.taken[1] && b.b.taken[0] > b.b.taken[1] && a.i < 9 ? 10 : 0) : 0, { seeds: 100, show }),
  },
});

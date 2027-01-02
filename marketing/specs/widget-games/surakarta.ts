import { widgetVideo, type MiniStep } from 'kit';
import { trailOf } from 'repo/games/surakarta/board';

const loops = (s: any) => (s.last.run ? trailOf(s.last.run).filter((x) => x < 0).length : 0);
const show = (e: MiniStep) => `${loops(e.mid)}/${loops(e.b)} ${e.after.frame.shown.scores}`;

export default widgetVideo({
  concept: 'friends',
  hook: 'Why does this board have loops?',
  caption: 'In this game from Java, a piece has to go around a corner loop to capture. Theo is waiting for his chance.',
  caps: ['Go around a loop to take a piece', 'Theo loops around and takes one too', 'Capture your sixth in the app to win'],
  seed: 47,
  tap: (e) => `[data-cell="${e.move[1].to}"]`,
  find: {
    best: (g) => g.search(2, ([a, b]) => (b.won && loops(a.mid) && loops(a.b) && loops(b.mid) ? loops(a.mid) + loops(a.b) + loops(b.mid) * 2 : 0), { seeds: 60, show }),
  },
});

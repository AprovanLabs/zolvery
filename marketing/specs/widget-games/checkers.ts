import { widgetVideo, type MiniStep } from 'kit';
import { count } from 'repo/games/checkers/board';

const took = (e: MiniStep) => count(e.a.board, 1) - count(e.mid.board, 1);
const lost = (e: MiniStep) => count(e.mid.board, 0) - count(e.b.board, 0);

export default widgetVideo({
  concept: 'friends',
  hook: 'Your checkers game can wait till lunch',
  caption: 'Keep a game of checkers going with a friend and take your turn whenever you have a minute.',
  caps: ['Trade pieces in the widget', 'Theo moves up from his own phone', 'A double jump in the app wins it'],
  seed: 48, at: 23, n: [2, 0, 1],
  tap: (e) => `[data-cell="${e.move[1].at(-1)}"]`,
  find: {
    // An even trade, then a double jump that ends the game.
    best: (g) => g.search(3, ([a, b, c]) => (c.won && !count(c.b.board, 1) && took(c) >= 2 && !took(a) && lost(a) && took(b) && !lost(b) ? 1 + took(b) + took(c) - Math.abs(count(a.a.board, 0) - count(a.a.board, 1)) / 10 : 0),
      { seeds: 80, show: (e) => `${took(e)}/${lost(e)} ${count(e.a.board, 0)}v${count(e.a.board, 1)}` }),
  },
});

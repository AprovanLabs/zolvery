import { widgetVideo } from 'kit';

export default widgetVideo({
  concept: 'home',
  hook: 'One quick hand while the coffee brews',
  caption: 'A few cards of solitaire in a widget, a quick look at another game, and your run is right where you left it.',
  caps: ['Build a run, one rank at a time', 'Switch games right in the widget', 'Your run is still going'],
  seed: 9, at: 16, n: [4, 1, 3], other: 'pyramid-solitaire',
  find: {
    // An unbroken run of seven cards that clears a peak.
    best: (g) => g.search(7, (w) => (w.every((e) => e.move[0] === 'play') && w[0].i < 20 ? 1 + w[0].moves.length + (w[6].move[1] < 3 ? 5 : 0) : 0), { seeds: 30 }),
  },
});

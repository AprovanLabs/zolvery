import { widgetVideo } from 'kit';

const gain = (a: any, b: any, seat: number) => b.counts[seat] - a.counts[seat];

export default widgetVideo({
  concept: 'friends',
  hook: 'Play a friend from your home screen',
  caption: 'Spread out from your corner and hold 41 of the 81 tiles first. Take each turn in a widget on your home screen.',
  caps: ['Pick a color to spread your patch', 'Theo answers from his home screen', 'Open the app to win the same game'],
  seed: 61,
  tap: (e) => ['.c-chip', e.move[1]],
  find: {
    best: (g) => g.search(2, ([a, b]) => {
      if (!b.won || a.replies!.length !== 1) return 0;
      const mine = gain(a.a, a.mid, 0), theirs = gain(a.mid, a.b, 1), last = gain(b.a, b.mid, 0);
      return mine >= 4 && theirs >= 4 && last >= 4 ? mine + theirs + last + a.b.counts[1] / 2 : 0;
    }, { seeds: 150, show: (e) => `${e.a.counts} > ${e.mid.counts} > ${e.b.counts}` }),
  },
});

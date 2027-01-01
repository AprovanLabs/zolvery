import { widgetVideo } from 'kit';

export default widgetVideo({
  concept: 'home',
  hook: 'Can you turn LORD into KING in five steps?',
  caption: 'FORD, FOND, FIND, KIND, KING. Did you find the same way there?',
  caps: ['FORD, FOND, then FIND', 'Try a different word game for a second', 'One more through KIND, then KING'],
  seed: 27, at: 0, n: [3, 1, 2], other: 'word-fit',
  find: {
    async best(g) {
      for (let seed = 1; seed <= 80; seed++) { const s = (await g.start(seed)).game.match.state; console.log(seed, s.from, s.solution.join(' ')); }
    },
  },
});

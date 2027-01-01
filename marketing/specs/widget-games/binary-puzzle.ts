import { widgetVideo } from 'kit';

export default widgetVideo({
  concept: 'home',
  hook: 'A logic puzzle on your home screen',
  caption: 'Fill each row and column with equal circles and squares, right in a widget on your home screen.',
  caps: ['Never three alike in a row', 'Switch to another game in the widget', 'Come back and finish your puzzle'],
  seed: 1, n: [3, 1, 2],
  other: 'dominosa',
});

// Makes maps for Back for Supper. A map is kept when always taking the most
// points per minute falls at least a fifth short of the best walk.
import { write } from '../../games/back-for-supper/walk';
import { makeDay } from './back-for-supper-make';
import { fill } from './bank';

await fill('back-for-supper', {
  make(level, random) {
    const made = makeDay(level, random);
    return made && write(made.day, made.best.steps);
  },
  same: (p) => p.split(';').slice(0, 4).join(';'),
});

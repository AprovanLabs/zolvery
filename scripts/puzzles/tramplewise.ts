// Generates meadows for Tramplewise and tries every order of walkers in each.
// Meadows are kept when order matters and hasty choices fall short.
import { write } from '../../games/tramplewise/meadow';
import { fill } from './bank';
import { make } from './tramplewise/make';

await fill('tramplewise', {
  make(level, random) {
    const made = make(level, random);
    return made && write(made.m, made.j.order);
  },
  same: (p) => p.split(' ')[0],
});

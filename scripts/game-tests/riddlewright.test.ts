import { expect, it } from 'vitest';
import { bankAt, bankSize } from '../../games/riddlewright/clues';
import { advise, clueProblem } from '../../games/riddlewright/words';

const PARTS = 24;
for (let part = 0; part < PARTS; part++)
  it(`has sound built-in clues, part ${part + 1}`, () => {
    for (let i = part; i < bankSize(); i += PARTS) {
      const c = bankAt(i);
      expect(clueProblem(c.clue, c), c.word).toBeNull();
      expect(advise(c.clue, c).tone, c.word).toBe('good');
    }
  });

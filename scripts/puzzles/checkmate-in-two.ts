// Fills the bank of Checkmate in Two. See checkmate-in-two/make.ts.
import { fill } from './bank';
import { generate, same } from './checkmate-in-two/make';

if (process.argv.includes('--collect')) await import('./checkmate-in-two/collect');
else
  await fill('checkmate-in-two', {
    counts: { easy: 240, medium: 360, hard: 240 },
    make: (level, random) => generate(String(random.next()), level),
    same,
  });

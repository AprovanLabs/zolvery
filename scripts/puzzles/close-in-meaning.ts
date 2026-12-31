// Builds Close in Meaning's vocabulary and the neighbors of each secret word.
// Words come from the English Speller Database. Nearness blends ConceptNet
// Numberbatch (CC BY-SA 4.0) with GloVe (PDDL).
import { chance, deriveSeed } from 'zolvery/runtime';
import { encode, hintsFor, loadWords, spread } from './facts/words';
import { emit } from './sources';

const { secrets, vocab, odd, nearest, packed } = await loadWords();
const random = chance(await deriveSeed('zolvery-puzzles', 'close-in-meaning'));
const files: Record<string, unknown> = {};
const made = secrets.map((w) => {
  const near = nearest(w);
  return { w, near, hints: hintsFor(w, near, vocab) };
});
// Keep similar secrets apart in the rotation.
const order = spread(made, (m) => m.near, random);
const show = process.argv.includes('--list');
order.forEach(({ w, near, hints }, d) => {
  files[`words/${String(d).padStart(3, '0')}`] = encode(w, near, hints);
  if (show)
    console.log(
      w,
      ':',
      hints
        .slice(0, 8)
        .map(([j]) => vocab[j])
        .join(' '),
      '|',
      hints
        .filter(([, r]) => r > 300)
        .slice(0, 4)
        .map(([j]) => vocab[j])
        .join(' '),
    );
});
if (process.argv.includes('--vocab')) console.log(vocab.join(' '));

console.log(`${vocab.length} words, ${odd.length} irregular forms, ${order.length} secrets`);
emit('close-in-meaning', files, { 'words.txt': packed(), 'forms.txt': `${odd.join(' ')}\n` });

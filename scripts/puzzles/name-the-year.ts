// Builds the daily sets of Name the Year from the fact bank. `--refresh`
// checks every year against Wikidata again.
import { type QuizEvent, ROUNDS } from '../../games/name-the-year/years';
import { readCollection, today, withDecisions, writeCollection } from './facts/bank';
import { checkEvents } from './facts/check-events';
import { dayKey, seeded, writeData } from './trivia/wiki';

let facts = readCollection('events-builtin');
if (process.argv.includes('--refresh')) {
  facts = await checkEvents(facts, today());
  writeCollection('events-builtin', facts);
}
const rows: QuizEvent[] = withDecisions(facts).map((f) => {
  if (f.review !== 'checked' && f.review !== 'approved')
    throw new Error(`${f.id} ${f.subject} is ${f.review}`);
  return { event: f.text!.event, year: f.value as number, topic: f.topic, note: f.text!.note };
});

// Each day takes one event from each era, in mixed order and with mixed topics.
const random = await seeded('name-the-year');
const sorted = rows.slice().sort((x, y) => x.year - y.year);
const days = Math.floor(rows.length / ROUNDS);
const pools = Array.from({ length: ROUNDS }, (_, i) =>
  random.shuffle(sorted.slice(i * days, (i + 1) * days)),
);
const files: Record<string, QuizEvent[]> = {};
for (let d = 0; d < days; d++) {
  const set: QuizEvent[] = [];
  for (const p of pools) {
    let k = p.findIndex((r) => !set.some((o) => o.topic === r.topic));
    if (k < 0) k = 0;
    set.push(p.splice(k, 1)[0]);
  }
  files[dayKey(d)] = random.shuffle(set);
}
console.log(`${days} days from ${rows.length} events`);
writeData('name-the-year', files);

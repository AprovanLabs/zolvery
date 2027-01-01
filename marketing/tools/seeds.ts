// Tries seeds for any turn-based game and lists those the first seat wins.
// pnpm marketing tool seeds <slug> [count] [level] ['{"setting":"value"}']
import { sim } from 'kit';
const [slug, count = '20', level = 'easy', settings = '{}'] = process.argv.slice(2);
const s = sim(slug);
console.log('settings', JSON.stringify(s.m.settings ?? {}));
for (let seed = 1; seed <= +count; seed++) {
  const r = await s.play(await s.start({ seed, level, settings: JSON.parse(settings) }), undefined, 300);
  const res = r.match.result;
  console.log(seed, `${r.log.length} moves`, res ? `winners ${JSON.stringify(res.winners)} ${res.label ?? ''}` : 'unfinished');
}

// Tries seeds for any turn-based game and lists those the first seat wins.
// pnpm marketing tool seeds <slug> [count] [level] ['{"setting":"value"}']
// LOG=<seed> prints every move of that seed's match instead.
import { sim } from 'kit';
const [slug, count = '20', level = 'easy', settings = '{}'] = process.argv.slice(2);
const s = sim(slug);
console.log('settings', JSON.stringify(s.m.settings ?? {}));
const play = async (seed: number) => s.play(await s.start({ seed, level, settings: JSON.parse(settings) }), undefined, 300);
if (process.env.LOG) {
  const r = await play(+process.env.LOG);
  console.log('start', JSON.stringify(r.hist[0].state).slice(0, 1500));
  r.log.forEach((l, i) => {
    const a = r.hist[i].state, b = r.hist[i + 1].state;
    const changed = Object.keys(b ?? {}).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map((k) => `${k}=${JSON.stringify(b[k]).slice(0, 80)}`);
    console.log(i, `seat ${l.seat}`, JSON.stringify(l.move), '|', changed.join(' ').slice(0, 300));
  });
  console.log(JSON.stringify(r.match.result ?? 'unfinished'));
} else for (let seed = 1; seed <= +count; seed++) {
  const r = await play(seed);
  const res = r.match.result;
  console.log(seed, `${r.log.length} moves`, res ? `winners ${JSON.stringify(res.winners)} ${res.label ?? ''}` : 'unfinished');
}

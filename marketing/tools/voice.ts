// @ts-nocheck
// Lists the spoken choices on offer through a match, to find a moment worth filming.
// pnpm marketing tool voice <slug> [seed] [pattern] ['{"count":3}']
// `pattern` is a regular expression over the choices. With ASK="a line|another" it also asks the model.
// MINI=1 lists mini mode's choices instead, where `at` counts the player's own moves.
// `seed` may be a range such as 1-20, and SHOTS=<dir> draws each moment found.
import { sim, legalTurn } from 'kit';
import { mkdirSync, writeFileSync } from 'node:fs';
import { miniGame } from '../voice/mini';
import { DEMO_MODEL, decided } from '../voice/take';
const [slug, seeds = '1', pattern = '.', open = '{}'] = process.argv.slice(2);
const want = new RegExp(pattern, 'i'), max = +(process.env.MAX ?? 200), limit = +(process.env.LIMIT ?? 30);
const [a, b = a] = seeds.split('-').map(Number);

async function* moments(seed) {
  if (process.env.MINI) {
    const g = await miniGame(slug, { seed, ...JSON.parse(open) });
    for (let i = 0; i < max && !g.frame.over; i++) {
      if (i >= +(process.env.FROM ?? 0)) yield { i, t: await g.turn(), g };
      await g.ahead();
    }
    return;
  }
  const s = sim(slug);
  const r = await s.play(await s.start({ seed, level: 'easy', ...JSON.parse(open) }), undefined, max);
  for (const [i, l] of r.log.entries()) if (l.seat === 0 && i >= +(process.env.FROM ?? 0)) yield { i, t: await legalTurn(s, slug, r.hist[i]) };
}

let shown = 0;
for (let seed = a; seed <= b && shown < limit; seed++) for await (const { i, t, g } of moments(seed)) {
  const all = [t.context, ...t.moves.map((m) => m.text ?? m.label)].join('\n');
  if (!t.moves.length || !(process.env.MINI ? want.test(all) : t.moves.some((m) => want.test(m.text ?? m.label)))) continue;
  console.log(`\n# seed ${seed} at ${i}: ${t.context ?? ''}`);
  for (const m of t.moves) console.log('  ' + (m.text ?? m.label));
  if (g && process.env.SHOTS) { mkdirSync(process.env.SHOTS, { recursive: true }); writeFileSync(`${process.env.SHOTS}/${slug}-${seed}-${i}.png`, g.png(g.lay(), 1)); }
  for (const q of (process.env.ASK ?? '').split('|').filter(Boolean)) {
    const d = await decided(t, q, DEMO_MODEL);
    console.log(`  > "${q}" -> ${d.status} ${d.status === 'ask' ? d.options.map((k) => t.moves[k].label).join(' | ') : t.moves[d.pick]?.label ?? ''} [${d.icon}] p=${d.p.toFixed(2)} sure=${(+d.sure).toFixed(2)}`);
  }
  if (++shown >= limit) break;
}
process.exit(0);

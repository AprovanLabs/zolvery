// @ts-nocheck
// Lists the spoken choices on offer through a match, to find a moment worth filming.
// pnpm marketing tool voice <slug> [seed] [pattern] ['{"count":3}']
// `pattern` is a regular expression over the choices. With ASK="a line|another" it also asks the model.
import { sim, legalTurn } from 'kit';
import { decide } from '../voice/decide.mjs';
import { DEMO_MODEL } from '../voice/take';
const [slug, seed = '1', pattern = '.', open = '{}'] = process.argv.slice(2);
const s = sim(slug), want = new RegExp(pattern, 'i'), max = +(process.env.MAX ?? 200), limit = +(process.env.LIMIT ?? 30);
const r = await s.play(await s.start({ seed: +seed, level: 'easy', ...JSON.parse(open) }), undefined, max);
let shown = 0;
for (const [i, l] of r.log.entries()) {
  if (l.seat !== 0 || i < +(process.env.FROM ?? 0)) continue;
  const t = await legalTurn(s, slug, r.hist[i]);
  if (!t.moves.length || !t.moves.some((m) => want.test(m.text ?? m.label))) continue;
  console.log(`\n# seed ${seed} at ${i}: ${t.context ?? ''}`);
  for (const m of t.moves) console.log('  ' + (m.text ?? m.label));
  for (const q of (process.env.ASK ?? '').split('|').filter(Boolean)) {
    const d = await decide(t, q, { model: DEMO_MODEL });
    console.log(`  > "${q}" -> ${d.status} ${d.status === 'ask' ? d.options.map((k) => t.moves[k].label).join(' | ') : t.moves[d.pick]?.label ?? ''} [${d.icon}] p=${d.p.toFixed(2)} sure=${(+d.sure).toFixed(2)}`);
  }
  if (++shown >= limit) break;
}
process.exit(0);

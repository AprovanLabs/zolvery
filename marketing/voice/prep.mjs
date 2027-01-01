// Prepares turns for command writing. Hides the synonym lists from the writer.
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { describe, fromControls } from './describe.mjs';
const [mode, inp, out] = process.argv.slice(2);
const REPO = new URL('../../', import.meta.url).pathname;
const rules = (slug) => { const f = `${REPO}games/${slug}/rules.md`; return existsSync(f) ? readFileSync(f, 'utf8').replace(/[#*`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 700) : ''; };
const first = (s) => s.split(/, (?=[a-z])/)[0];
let turns = [];
if (mode === 'legal') {
  turns = JSON.parse(readFileSync(inp, 'utf8')).map((t) => ({ ...t, moves: t.moves.map((m) => {
    const facts = (m.about ?? []).map((a) => (/^(piece|king|\w+ on )/.test(a) ? a : first(a)));
    if (m.slot) facts.push(`position ${m.slot[0] + 1} of ${m.slot[1]} counting from the left`);
    if (m.col) facts.push(`of ${m.col[1]} columns counted from the left`);
    if (m.at) facts.push(`row ${m.at[0] + 1} of ${t.grid[0]} from top, column ${m.at[1] + 1} of ${t.grid[1]} from left`);
    if (m.from) facts.push(`from row ${m.from[0] + 1} col ${m.from[1] + 1} to row ${m.to[0] + 1} col ${m.to[1] + 1} as the player sees it, row 1 at top`);
    return { ...m, gen: `${m.label}${facts.length ? ` (${facts.join('; ')})` : ''}` };
  }) }));
} else {
  const max = +(process.env.MAX ?? 4);
  for (const f of readdirSync(inp).filter((f) => f.endsWith('.json'))) {
    const r = JSON.parse(readFileSync(`${inp}/${f}`, 'utf8'));
    let n = 0;
    for (const s of r.snaps) {
      if (s.controls.length < 2 || n >= max) continue;
      n++;
      const t = fromControls(s);
      turns.push({ id: `${r.slug}:${s.at}`, slug: r.slug, category: r.category, game: r.name, source: 'screen', rules: rules(r.slug) || r.description, context: t.context, img: `${inp}/${s.img}`,
        moves: describe(t.moves).map((m) => ({ ...m, gen: m.label + (m.about[0]?.startsWith('in ') ? ` [${m.about[0]}]` : '') })) });
    }
  }
}
writeFileSync(out, JSON.stringify(turns));
console.log(turns.length, 'turns');

// Recomputes the wording of prepared turns, keeping their order.
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, fromControls } from './describe.mjs';
const [f] = process.argv.slice(2);
const turns = JSON.parse(readFileSync(f, 'utf8'));
for (const t of turns) {
  if (t.source === 'legal') t.moves = describe(t.moves, t.grid);
  else {
    const r = JSON.parse(readFileSync(t.img.replace(/[^/]+$/, t.slug + '.json'), 'utf8'));
    const s = r.snaps.find((s) => t.img.endsWith('/' + s.img));
    const d = fromControls(s);
    t.context = d.context;
    const by = Object.fromEntries(describe(d.moves).map((m) => [m.i, m]));
    t.moves = t.moves.map((m) => ({ ...by[m.i], gen: m.gen }));
  }
}
writeFileSync(f, JSON.stringify(turns));

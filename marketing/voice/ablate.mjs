// Writes variants of the turns with less metadata.
import { readFileSync, writeFileSync } from 'node:fs';
import { describe } from './describe.mjs';
const [inp, pre] = process.argv.slice(2);
const T = JSON.parse(readFileSync(inp, 'utf8'));
const w = (n, f) => writeFileSync(`${pre}-${n}.json`, JSON.stringify(T.map(f)));
const only = (t, f) => ({ ...t, moves: t.moves.map((m) => ({ ...m, text: f(m) })) });
if (T[0].source === 'legal') {
  w('raw', (t) => only({ ...t, context: '' }, (m) => JSON.stringify(m.move)));
  w('label', (t) => only(t, (m) => m.label));
  w('derived', (t) => ({ ...t, moves: describe(t.moves.map((m) => ({ ...m, about: [] })), t.grid) }));
  w('facts', (t) => only(t, (m) => (m.about?.length ? `${m.label} (${m.about.join('; ')})` : m.label)));
} else {
  w('label', (t) => only(t, (m) => m.label));
}
if (T[0].moves[0].orig !== undefined) {
  const base = (m) => [m.orig, ...(m.about ?? []).slice(1).filter((a) => !(m.facts ?? []).includes(a) && !a.startsWith('also said'))];
  const v = (f, ctx) => (t) => ({ ...t, context: ctx ? t.context : t.origContext, moves: describe(t.moves.map((m) => ({ ...m, about: [...base(m), ...f(m)] }))) });
  w('rlabel', v(() => []));
  w('ralias', v((m) => ['also said: ' + (m.aliases ?? []).join(', ')]));
  w('rfacts', v((m) => m.facts ?? []));
  w('rstate', v(() => [], true));
}

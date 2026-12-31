// Checks the pairs in trivia/pairs.txt whose topic names a Wikidata property,
// and lists those Wikidata doesn't confirm, for a person to look at.
// `pnpm puzzles trivia-check`
import { typedKey } from '../../packages/kit/src/play/typed';
import { readPairs } from './trivia/pairs';
import { sparql } from './trivia/source';

const quote = (s: string) => `"${s.replace(/["\\]/g, '\\$&')}"`;
const last = (s: string) => typedKey(s.split(' ').pop()!);

let total = 0;
let missing = 0;
for (const t of readPairs()) {
  if (!t.check) continue;
  const found = new Map<string, string[]>();
  for (let i = 0; i < t.pairs.length; i += 25) {
    const names = t.pairs.slice(i, i + 25).flatMap((p) => [p.a, p.a.replace(/^The /, '')]);
    const values = [...new Set(names)].flatMap((n) => [`${quote(n)}@en`, `${quote(n)}@mul`]);
    const rows = await sparql(
      `SELECT ?l ?bLabel WHERE { VALUES ?l { ${values.join(' ')} } ?a rdfs:label|skos:altLabel ?l. ?a wdt:${t.check} ?b. LABELS }`,
    );
    for (const r of rows) {
      const k = typedKey(r.l);
      found.set(k, [...(found.get(k) ?? []), r.bLabel]);
    }
  }
  for (const p of t.pairs) {
    total++;
    const got = found.get(typedKey(p.a)) ?? [];
    if (got.some((g) => typedKey(g).includes(last(p.b)) || typedKey(p.b).includes(last(g))))
      continue;
    missing++;
    console.log(
      `${t.id}: ${p.a} = ${p.b}  (Wikidata: ${[...new Set(got)].slice(0, 4).join(', ') || 'none'})`,
    );
  }
}
console.log(`${total - missing} of ${total} confirmed`);

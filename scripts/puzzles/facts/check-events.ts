// Confirms the years of hand-written events. Each year must appear among the
// dates Wikidata gives for that article's item or, for events in a person's
// life or a thing's history, in the article's opening.
import { intros, sparql } from '../trivia/wiki';
import { type Fact, wikidataUrl, wikipediaUrl } from './bank';
import { articles, chunks } from './wikidata';

// When something happened, began, ended, opened, was published, discovered, or died.
const PROPS =
  'P569 P585 P580 P582 P571 P1619 P577 P575 P1191 P570 P576 P729 P606 P619 P1317 P3999 P1249 P6949 P10135 P5204 P7124 P2031 P2669 P9448 P746 P2754 P1319'.split(
    ' ',
  );
// Terms of office, awards, and notable events carry their dates as qualifiers.
const QUALIFIED = 'P39 P793 P1344 P166 P607 P463 P800'.split(' ');

/** The Wikidata id in a fact's url. */
export const itemOf = (f: Fact) => /wikidata\.org\/wiki\/(Q\d+)/.exec(f.url ?? '')?.[1];

/** Checks events by their `subject`, an English Wikipedia title. Throws on any that fail. */
export async function checkEvents(facts: Fact[], day: string): Promise<Fact[]> {
  const found = await articles(facts.map((f) => f.subject));
  const years = new Map<string, Set<number>>();
  for (const c of chunks([...new Set([...found.values()].map((a) => a.id))], 100)) {
    const values = `VALUES ?x { ${c.map((i) => `wd:${i}`).join(' ')} }`;
    const rows = [
      ...(await sparql(`SELECT DISTINCT ?x ?y WHERE { ${values}
        { ${PROPS.map((p) => `{ ?x p:${p}/ps:${p} ?t }`).join(' UNION ')} } BIND(YEAR(?t) AS ?y) }`)),
      ...(await sparql(`SELECT DISTINCT ?x ?y WHERE { ${values}
        { ${QUALIFIED.map((p) => `{ ?x p:${p} ?s }`).join(' UNION ')} }
        VALUES ?q { pq:P580 pq:P582 pq:P585 } ?s ?q ?t. BIND(YEAR(?t) AS ?y) }`)),
    ];
    for (const r of rows) {
      if (!years.has(r.x)) years.set(r.x, new Set());
      years.get(r.x)!.add(Number(r.y));
    }
  }
  const dated = (f: Fact) => !!years.get(found.get(f.subject)?.id ?? '')?.has(f.value as number);
  const text = await intros(
    facts.filter((f) => found.has(f.subject) && !dated(f)).map((f) => found.get(f.subject)!.title),
  );
  const bad: string[] = [];
  const out = facts.map((f) => {
    const a = found.get(f.subject);
    if (!a) {
      bad.push(`MISSING ${f.value} ${f.subject}`);
      return f;
    }
    if (!dated(f) && !new RegExp(`\\b${f.value}\\b`).test(text.get(a.title) ?? '')) {
      const y = f.value as number;
      const near = [...(years.get(a.id) ?? [])].sort((p, q) => Math.abs(p - y) - Math.abs(q - y));
      bad.push(`DIFFERS ${y} ${f.subject} ${a.id} ${near.slice(0, 6).join(' ')}`);
    }
    return {
      ...f,
      url: wikidataUrl(a.id),
      confirm: wikipediaUrl(a.title),
      checked: day,
      review: f.review === 'unchecked' ? ('checked' as const) : f.review,
    };
  });
  if (bad.length) throw new Error(`${bad.length} events need checking\n${bad.join('\n')}`);
  return out;
}

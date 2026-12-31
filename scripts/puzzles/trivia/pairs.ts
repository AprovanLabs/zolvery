// Reads the reviewed pairs in pairs.txt.
import { readFileSync } from 'node:fs';
import { HERE } from './source';

export interface Pair {
  a: string;
  b: string;
  group?: string;
}
export interface Topic {
  id: string;
  category: string;
  title: string;
  sides: [string, string];
  /** Wikidata property that links a to b, for checking. */
  check?: string;
  pairs: Pair[];
}

export function readPairs(file = `${HERE}/pairs.txt`): Topic[] {
  const topics: Topic[] = [];
  for (const raw of readFileSync(file, 'utf8').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      const f = line
        .slice(1)
        .split('|')
        .map((x) => x.trim());
      if (f.length < 5 || !/^[a-z]+$/.test(f[0])) continue;
      topics.push({
        id: f[0],
        category: f[1],
        title: f[2],
        sides: [f[3], f[4]],
        ...(f[5] ? { check: f[5] } : {}),
        pairs: [],
      });
      continue;
    }
    const [a, b, group] = line.split(' = ').map((x) => x.trim());
    if (!a || !b) throw new Error(`Can't read "${line}"`);
    const t = topics[topics.length - 1];
    if (t.pairs.some((p) => p.a === a)) throw new Error(`${t.id}: ${a} twice`);
    t.pairs.push(group ? { a, b, group } : { a, b });
  }
  return topics;
}

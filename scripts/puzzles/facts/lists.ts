// Reads the closed answer lists of Past the Obvious and checks that they are whole.
export interface Entry {
  name: string;
  aliases: string[];
  title: string;
  tags: Set<string>;
  maybe: Set<string>;
  /** Accepted, but outside the stated list. */
  extra?: boolean;
  boost: number;
  years: number[];
  fame: number;
}
export interface List {
  id: string;
  topic: string;
  scope: string;
  people: boolean;
  wd: boolean;
  nowiki?: boolean;
  strip: string[];
  entries: Entry[];
  prompts: [string, string][];
  starts?: [string, string, number];
  /** How many entries the list (`n`) or one of its tags must count. */
  counts?: Record<string, number>;
}

export const entry = (name: string, title = name): Entry => ({
  name,
  aliases: [],
  title,
  tags: new Set(),
  maybe: new Set(),
  boost: 0,
  years: [],
  fame: 0,
});

function readEntry(raw: string): Entry {
  let t = raw.trim();
  const tags = [...t.matchAll(/ #(\S+)/g)].map((m) => m[1]);
  t = t.replace(/( #\S+)+$/, '');
  let boost = 0;
  let extra = false;
  while (/^[+\-~]/.test(t)) {
    if (t[0] === '~') extra = true;
    else boost += t[0] === '+' ? 1 : -1;
    t = t.slice(1);
  }
  const [left, title] = t.split(' @');
  const [name, more] = left.split(' = ');
  const e = entry(name.trim(), (title ?? name).trim());
  e.aliases = more ? more.split(';').map((a) => a.trim()) : [];
  e.boost = boost;
  if (extra) e.extra = true;
  for (const g of tags) (g.startsWith('~') ? e.maybe : e.tags).add(g.replace('~', ''));
  return e;
}

export function readLists(text: string): List[] {
  const lists: List[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim() || line.startsWith('//')) continue;
    const cur = lists[lists.length - 1];
    if (line.startsWith('== ')) {
      const [id, topic, scope, opts = ''] = line.slice(3).split(' | ');
      const o = opts.split(' ');
      lists.push({
        id,
        topic,
        scope,
        people: o.includes('people'),
        wd: !o.includes('nowd'),
        nowiki: o.includes('nowiki'),
        strip: (o.find((x) => x.startsWith('strip=')) ?? '=')
          .split('=')[1]
          .split(',')
          .filter(Boolean),
        counts: Object.fromEntries(
          o
            .filter((x) => /^\w+=\d+$/.test(x))
            .map((x) => [x.split('=')[0], Number(x.split('=')[1])]),
        ),
        entries: [],
        prompts: [],
      });
    } else if (line.startsWith('> '))
      cur.prompts.push(line.slice(2).split(' | ') as [string, string]);
    else if (line.startsWith('start: ')) {
      const [what, letters, min] = line.slice(7).split(' | ');
      cur.starts = [what, letters, Number(min)];
    } else for (const part of line.split(' | ')) cur.entries.push(readEntry(part));
  }

  return lists;
}

const counted = (l: List) => l.entries.filter((e) => !e.extra);

/** Lists whose entries follow another list one for one, and the tags both must share. */
const PAIRED: [string, string, string[]][] = [
  [
    'countries',
    'capitals',
    'as eu af sa na oc land isl union es ar ussr gulf sea carib cam med'.split(' '),
  ],
  ['states', 'statecaps', 's w mw ne col'.split(' ')],
];

/** What is missing or contradictory in the lists. */
export function listProblems(lists: List[]): string[] {
  const out: string[] = [];
  for (const l of lists) {
    const all = counted(l);
    for (const [k, n] of Object.entries(l.counts ?? {})) {
      const got = k === 'n' ? all.length : all.filter((e) => e.tags.has(k)).length;
      if (got !== n) out.push(`${l.id}: ${got} ${k === 'n' ? 'entries' : `#${k}`}, expected ${n}`);
    }
    const stated = /^(?:From )?[Tt]he (\d+) (?!.*\b(?:and|through)\b)/.exec(l.scope);
    if (stated && !l.counts?.n) out.push(`${l.id}: its scope states ${stated[1]}, so give n=`);
    const known = new Set(l.entries.flatMap((e) => [...e.tags, ...e.maybe]));
    for (const [ask, filter] of l.prompts)
      for (const t of filter.split(' ')) {
        const tag = t.replace(/^!/, '');
        if (/^[a-z][a-z0-9]*$/.test(tag) && tag !== 'dbl' && !known.has(tag))
          out.push(`${l.id}: no entry has #${tag} for "${ask}"`);
      }
  }
  for (const [a, b, tags] of PAIRED) {
    const one = lists.find((l) => l.id === a);
    const two = lists.find((l) => l.id === b);
    if (!one || !two) continue;
    const [x, y] = [counted(one), counted(two)];
    if (x.length !== y.length) {
      out.push(`${b}: ${y.length} entries for ${x.length} ${a}`);
      continue;
    }
    x.forEach((e, i) => {
      for (const t of tags)
        if (e.tags.has(t) !== y[i].tags.has(t))
          out.push(`${b}: ${y[i].name} and ${e.name} disagree on #${t}`);
    });
  }
  return out;
}

// Builds the daily sets of Past the Obvious. Closed lists come from
// past-the-obvious.txt and from Wikidata (trivia/derived.ts). Answers are
// ranked by recent English Wikipedia pageviews and adjusted by hand.
import {
  LONGEST,
  nameOf,
  type Prompt,
  plain,
  ROUNDS,
  readPrompts,
} from '../../games/past-the-obvious/answers';
import { DERIVED } from './trivia/derived';
import {
  dayKey,
  items,
  resolveTitles,
  seeded,
  snapshot,
  source,
  sparql,
  views,
  writeData,
} from './trivia/wiki';

interface Entry {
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
interface List {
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
}

const entry = (name: string, title = name): Entry => ({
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

const lists: List[] = [];
for (const line of source('../past-the-obvious.txt').split('\n')) {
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

// ---------- Fetched facts ----------

interface Facts {
  derived: Record<string, [title: string, years: number[], woman: boolean][]>;
  elements: [number, string, string][];
  stars: string[];
  /** title -> [fame, aliases] */
  about: Record<string, [number, string[]]>;
}

const titleOf = (url: string) => decodeURIComponent(url.split('/wiki/')[1]).replace(/_/g, ' ');
const bare = (t: string) => t.replace(/ \([^)]*\)$/, '');
const EN = '?a schema:about ?x; schema:isPartOf <https://en.wikipedia.org/>.';

async function fetchAll(): Promise<Facts> {
  const derived: Facts['derived'] = {};
  for (const d of DERIVED) {
    const named = [...(d.office ?? []), ...(d.award ?? [])];
    const ids = [...(d.ids ?? [])];
    if (named.length) {
      const got = await items(named);
      for (const n of named) {
        if (!got.has(n)) throw new Error(`No item for ${n}`);
        ids.push(got.get(n)!.id);
      }
    }
    const [p, q] = d.office ? ['P39', 'P580'] : ['P166', 'P585'];
    const kind = d.films ? '?x wdt:P31/wdt:P279* wd:Q11424.' : '?x wdt:P31 wd:Q5.';
    const rows = await sparql(`SELECT ?a ?y ?g WHERE { hint:Query hint:optimizer "None".
      VALUES ?v { ${ids.map((i) => `wd:${i}`).join(' ')} } ?s ps:${p} ?v. ?x p:${p} ?s. ${kind}
      ?s pq:${q} ?d. BIND(YEAR(?d) AS ?y) ${EN} OPTIONAL { ?x wdt:P21 ?g } }`);
    const by = new Map<string, [string, number[], boolean]>();
    for (const r of rows) {
      const t = titleOf(r.a);
      const y = Number(r.y);
      if (y > d.to || y < (d.from ?? 0) || d.drop?.includes(t)) continue;
      const m = by.get(t) ?? [t, [], r.g === 'Q6581072'];
      if (!m[1].includes(y)) m[1].push(y);
      by.set(t, m);
    }
    for (const [t, y] of d.add ?? []) {
      const m = by.get(t);
      if (m) m[1].push(y);
      else by.set(t, [t, [y], false]);
    }
    derived[d.id] = [...by.values()].map(([t, ys, w]): [string, number[], boolean] => [
      t,
      ys.sort(),
      w,
    ]);
    derived[d.id].sort((a, b) => a[1][0] - b[1][0] || a[0].localeCompare(b[0]));
  }
  const el = await sparql(
    `SELECT ?z ?sym ?a WHERE { ?x wdt:P31 wd:Q11344; wdt:P1086 ?z; wdt:P246 ?sym. ${EN} }`,
  );
  const elements = el
    .map((r): [number, string, string] => [Number(r.z), r.sym, titleOf(r.a)])
    .filter((e) => e[0] <= 118)
    .sort((a, b) => a[0] - b[0]);
  const st = await sparql(`SELECT ?a WHERE { ?x wdt:P31 wd:Q8928. ${EN} }`);
  const stars = [
    ...new Set([
      ...st.map((r) => titleOf(r.a)).filter((t) => t !== 'Yakana'),
      'Aries (constellation)',
      'Cancer (constellation)',
    ]),
  ].sort();

  const want: string[] = [];
  const withAliases = new Set<string>();
  for (const l of lists)
    if (!l.nowiki)
      for (const e of l.entries) {
        want.push(e.title);
        if (l.wd) withAliases.add(e.title);
      }
  for (const d of DERIVED)
    for (const [t] of derived[d.id]) {
      want.push(t);
      if (d.people) withAliases.add(t);
    }
  want.push(...elements.map((e) => e[2]), ...stars);
  const real = await resolveTitles(want);
  const got = await items([...real.values()]);
  const seen = await views([...got.keys()]);
  const about: Facts['about'] = {};
  for (const t of want) {
    const r = real.get(t)!;
    const it = got.get(r);
    if (!it || /disambiguation/i.test(it.about)) continue;
    // Pageviews lead; the number of languages an article has steadies news spikes.
    const fame = Math.log10((seen.get(r) ?? 0) + 1) * 0.6 + Math.log10(it.links + 1) * 0.8;
    about[t] = [Math.round(fame * 100) / 100, withAliases.has(t) ? it.aliases.slice(0, 6) : []];
  }
  return { derived, elements, stars, about };
}

const facts = await snapshot('past-the-obvious', fetchAll);

// ---------- Derived lists ----------

let problems = 0;
const complain = (m: string) => {
  problems++;
  console.log(m);
};

for (const d of DERIVED) {
  const rows = facts.derived[d.id] ?? [];
  if (rows.length < d.count[0] || rows.length > d.count[1])
    complain(
      `${d.id}: ${rows.length} members: ${rows.map((r) => `${r[0]} ${r[1][0]}`).join('; ')}`,
    );
  const l: List = {
    id: d.id,
    topic: d.topic,
    scope: d.scope,
    people: !!d.people,
    wd: !!d.people,
    strip: [],
    entries: [],
    prompts: d.prompts,
  };
  for (const [t, years, woman] of rows) {
    const e = entry(bare(t), t);
    e.years = years;
    if (woman) e.tags.add('woman');
    const fix = d.names?.[e.name];
    if (fix) {
      const m = /^([+-]*)([^=]*)(?:=(.*))?$/.exec(fix)!;
      e.boost = [...m[1]].reduce((n, c) => n + (c === '+' ? 1 : -1), 0);
      if (m[2].trim()) {
        e.aliases.push(e.name);
        e.name = m[2].trim();
      }
      if (m[3]) e.aliases.push(...m[3].split(';').map((a) => a.trim()));
    }
    l.entries.push(e);
  }
  lists.push(l);
}

{
  const inRange = (z: number, ...r: [number, number][]) => r.some(([a, b]) => z >= a && z <= b);
  const gas = [1, 2, 7, 8, 9, 10, 17, 18, 36, 54, 86];
  const nonmetal = [...gas, 5, 6, 14, 15, 16, 33, 34, 35, 52, 53, 85];
  const person = [62, 64, 96, 99, 100, 101, 102, 103, 104, 106, 107, 109, 111, 112, 114, 118];
  const place = [
    12, 21, 29, 31, 32, 38, 39, 63, 65, 67, 68, 69, 71, 72, 75, 84, 87, 95, 97, 98, 105, 108, 110,
    113, 115, 117,
  ];
  const sky = [2, 34, 46, 52, 58, 92, 93, 94];
  const odd = [11, 19, 26, 29, 47, 50, 51, 79, 80, 82, 74];
  const us: Record<string, string> = { Aluminium: 'Aluminum', Caesium: 'Cesium' };
  if (facts.elements.length !== 118) complain(`${facts.elements.length} elements`);
  lists.push({
    id: 'elements',
    topic: 'Science',
    scope: 'From the periodic table',
    people: false,
    wd: false,
    strip: [],
    starts: ['a chemical element', 'ABCMNPRST', 7],
    prompts: [
      ['Name a chemical element', '*'],
      ['Name a chemical element that is a gas at room temperature', 'gas'],
      ['Name a noble gas', 'noble'],
      ['Name a nonmetal element', 'nonmetal'],
      ['Name a metal element', 'metal'],
      ['Name a transition metal', 'trans'],
      ['Name an element named after a real person', 'person'],
      ['Name an element named after a place', 'place'],
      ['Name an element named after something in the sky', 'sky'],
      ["Name an element whose symbol doesn't match its English name", 'odd'],
      ['Name an element with a one-letter symbol', 'one'],
      ['Name one of the first 20 elements', 'light'],
      ['Name an element heavier than lead', 'heavy'],
      ['Name a synthetic element heavier than uranium', 'synth'],
      ['Name a lanthanide or actinide element', 'fblock'],
      ['Name an element whose name does not end in "-ium"', 'noium'],
      ['Name an element with six letters or fewer', 'len<=6'],
      ['Name an element with nine or more letters', 'len>=9'],
      ['Name an alkali or alkaline earth metal', 'sblock'],
      ['Name an element from the fourth row of the periodic table', 'row4'],
      ['Name an element from the fifth row of the periodic table', 'row5'],
      ['Name an element from the sixth row of the periodic table', 'row6'],
      ['Name an element whose symbol starts with C', 'symc'],
      ['Name an element whose symbol starts with S, T, or P', 'symstp'],
      ['Name an element whose name ends in "-ine" or "-on"', 'ineon'],
      ['Name an element with a "y" in its name', '~y'],
    ],
    entries: facts.elements.map(([z, sym, t]) => {
      const b = bare(t);
      const e = entry(us[b] ?? b, t);
      if (us[b]) e.aliases.push(b);
      if (b === 'Sulfur') e.aliases.push('Sulphur');
      const tag = (g: string, on: boolean) => on && e.tags.add(g);
      tag('gas', gas.includes(z));
      tag('noble', [2, 10, 18, 36, 54, 86].includes(z));
      if (z === 118) e.maybe.add('noble');
      tag('nonmetal', nonmetal.includes(z));
      if ([32, 51, 84].includes(z)) e.maybe.add('nonmetal');
      tag('metal', !nonmetal.includes(z) && z < 109);
      if (z >= 109) e.maybe.add('metal');
      tag('trans', inRange(z, [21, 30], [39, 48], [72, 80], [104, 112]));
      if ([57, 71, 89, 103].includes(z)) e.maybe.add('trans');
      tag('person', person.includes(z));
      tag('place', place.includes(z));
      if ([66, 70, 44].includes(z)) e.maybe.add('place');
      tag('sky', sky.includes(z));
      tag('odd', odd.includes(z));
      tag('one', sym.length === 1);
      tag('light', z <= 20);
      tag('heavy', z > 82);
      tag('synth', z > 92);
      tag('fblock', inRange(z, [57, 71], [89, 103]));
      tag('noium', !e.name.endsWith('ium'));
      tag('ineon', /(ine|on)$/.test(e.name));
      tag('row4', inRange(z, [19, 36]));
      tag('row5', inRange(z, [37, 54]));
      tag('row6', inRange(z, [55, 86]));
      tag('symc', sym[0] === 'C');
      tag('symstp', 'STP'.includes(sym[0]));
      tag('sblock', [3, 4, 11, 12, 19, 20, 37, 38, 55, 56, 87, 88].includes(z));
      if (['Oxygen', 'Gold', 'Hydrogen', 'Helium', 'Carbon', 'Iron', 'Silver'].includes(b))
        e.boost = 1;
      if (z > 94) e.boost = z > 103 ? -2 : -1;
      if (
        [
          'Neon',
          'Nitrogen',
          'Copper',
          'Calcium',
          'Sodium',
          'Uranium',
          'Zinc',
          'Tin',
          'Lead',
          'Mercury',
          'Platinum',
          'Lithium',
        ].includes(b)
      )
        e.boost = 1;
      return e;
    }),
  });
}

{
  const zodiac =
    'Aries Taurus Gemini Cancer Leo Virgo Libra Scorpius Sagittarius Capricornus Aquarius Pisces'.split(
      ' ',
    );
  const animals =
    'Aquila Aries Camelopardalis Canes_Venatici Canis_Major Canis_Minor Capricornus Cetus Chamaeleon Columba Corvus Cygnus Delphinus Dorado Draco Equuleus Grus Hydra Hydrus Lacerta Leo Leo_Minor Lepus Lupus Lynx Monoceros Musca Pavo Pegasus Phoenix Pisces Piscis_Austrinus Scorpius Serpens Taurus Tucana Ursa_Major Ursa_Minor Volans Vulpecula Apus Cancer'
      .split(' ')
      .map((s) => s.replace('_', ' '));
  const alias: Record<string, string[]> = {
    'Ursa Major': ['Great Bear', 'Big Dipper', 'Big Bear'],
    'Ursa Minor': ['Little Bear', 'Little Dipper'],
    Scorpius: ['Scorpio'],
    Capricornus: ['Capricorn'],
    Crux: ['Southern Cross'],
    'Canis Major': ['Great Dog', 'Big Dog'],
    'Canis Minor': ['Little Dog'],
    Draco: ['Dragon'],
    Cygnus: ['Swan'],
    Aquila: ['Eagle'],
    Boötes: ['Bootes'],
  };
  if (facts.stars.length !== 88) complain(`${facts.stars.length} constellations`);
  lists.push({
    id: 'stars',
    topic: 'Sky',
    scope: 'From the 88 official constellations',
    people: false,
    wd: false,
    strip: [],
    starts: ['a constellation', 'ACLPS', 6],
    prompts: [
      ['Name a constellation', '*'],
      ['Name a constellation named after an animal or creature', 'animal'],
      ['Name a constellation that is not a sign of the zodiac', '!zodiac'],
      ['Name a constellation with a two-word name', 'words>=2'],
    ],
    entries: facts.stars.map((t) => {
      const e = entry(bare(t), t);
      e.aliases = alias[e.name] ?? [];
      if (zodiac.includes(e.name)) e.tags.add('zodiac');
      if (animals.includes(e.name)) e.tags.add('animal');
      if (e.name === 'Centaurus') e.maybe.add('animal');
      if (e.name === 'Ophiuchus') e.boost = -1;
      if (e.name === 'Orion' || e.name === 'Ursa Major') e.boost = 1;
      return e;
    }),
  });
}

// ---------- Names ----------

const SUFFIX = /^(jr|sr|ii|iii|iv|2|3|4)$/;
const PARTICLE =
  /^(van|von|de|del|della|der|den|di|da|du|la|le|al|el|bin|ibn|ten|ter|st|dos|das|af|y)$/;

function split(name: string) {
  const w = plain(name.split(',')[0]).split(' ');
  while (w.length > 1 && SUFFIX.test(w[w.length - 1])) w.pop();
  let i = w.length - 1;
  while (i > 1 && PARTICLE.test(w[i - 1])) i--;
  return { w, first: w[0], last: w.slice(i).join(' '), tail: w[w.length - 1] };
}

const ROMAN: Record<string, string> = { i: '1' };
function aliasesOf(l: List, e: Entry): string[] {
  const out = new Set<string>();
  const own = plain(e.name);
  const add = (a: string) => {
    const p = plain(a);
    if (p && p.replace(/ /g, '') !== own.replace(/ /g, '')) out.add(p);
  };
  for (const a of e.aliases) add(a);
  const words = own.split(' ');
  if (words[0] === 'a' || words[0] === 'an') if (words.length > 1) add(words.slice(1).join(' '));
  if (words.length > 1 && ROMAN[words[words.length - 1]]) add(`${words.slice(0, -1).join(' ')} 1`);
  if (l.id === 'monarchs') {
    const bare = own.replace(/^(king|queen) /, '');
    if (/ \d$/.test(bare)) add(bare.replace(/ \d$/, ''));
    add(`king ${bare}`);
    add(`queen ${bare}`);
  }
  if (/ and /.test(own)) add(own.replace(/ and /g, ' n '));
  const colon = e.name.split(':')[0];
  if (colon !== e.name && colon.length > 5) add(colon);
  if (l.people) {
    const { w, first, last, tail } = split(e.name);
    if (w.length > 1) {
      add(w.join(' '));
      add(`${first} ${last}`);
      add(last);
      if (tail !== last) add(tail);
      // Double surnames such as García Lorca.
      if (w.length >= 3 && w[1].length > 2 && !PARTICLE.test(w[1])) add(w.slice(-2).join(' '));
    }
    for (const a of facts.about[e.title]?.[1] ?? []) {
      const p = plain(a);
      // Only full alternative names; Wikidata's short ones are often noise.
      if (
        p.includes(' ') &&
        p.length >= 6 &&
        p.length <= 32 &&
        !/\d/.test(p) &&
        p.split(' ').includes(tail)
      )
        add(p);
    }
  }
  return [...out].slice(0, 10);
}

for (const l of lists) {
  l.entries.forEach((e, i) => {
    if (l.nowiki) {
      e.fame = -i / 100 + e.boost;
      return;
    }
    const f = facts.about[e.title];
    if (!f) complain(`${l.id}: no article "${e.title}"`);
    e.fame = (f?.[0] ?? 0) + e.boost * 0.6;
  });
  l.entries.sort((a, b) => b.fame - a.fame);
}

// ---------- Prompts ----------

/** The part of a name that letter filters look at. */
const keyName = (l: List, e: Entry) =>
  l.people
    ? split(e.name).last
    : e.name
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f'.]/g, '')
        .replace(/^the /, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();

type Test = 0 | 1 | 2; // no, maybe, yes
function test(l: List, e: Entry, term: string): Test {
  const yes = (b: boolean): Test => (b ? 2 : 0);
  if (term === '*') return 2;
  if (term.startsWith('!')) {
    const t = term.slice(1);
    return e.tags.has(t) ? 0 : e.maybe.has(t) ? 1 : 2;
  }
  let m = /^y(<|>=)(\d+)$/.exec(term);
  if (m) {
    const n = Number(m[2]);
    return yes(e.years.some((y) => (m![1] === '<' ? y < n : y >= n)));
  }
  if (term.startsWith('^first:'))
    return yes(term.slice(7).split(',').includes(split(e.name).first));
  const k = keyName(l, e);
  const flat = k.replace(/ /g, '');
  if (term[0] === '^') return yes(term.slice(1).toLowerCase().includes(flat[0]));
  if (term[0] === '$') return yes(flat.endsWith(term.slice(1)));
  if (term[0] === '~') return yes(flat.includes(term.slice(1)));
  if (term === 'dbl') return yes(/([a-z])\1/.test(k));
  m = /^(len|words)(<=|>=|=)(\d+)$/.exec(term);
  if (m) {
    const v = m[1] === 'len' ? flat.length : k.split(' ').length;
    const n = Number(m[3]);
    return yes(m[2] === '<=' ? v <= n : m[2] === '>=' ? v >= n : v === n);
  }
  return e.tags.has(term) ? 2 : e.maybe.has(term) ? 1 : 0;
}

interface Made extends Prompt {
  list: string;
  group: string;
}

const cache = new Map<Entry, string[]>();
const alias = (l: List, e: Entry) => {
  if (!cache.has(e)) cache.set(e, aliasesOf(l, e));
  return cache.get(e)!;
};

function near(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 3) return false;
  let same = 0;
  const pool = new Map<string, number>();
  for (const c of a) pool.set(c, (pool.get(c) ?? 0) + 1);
  for (const c of b) {
    const n = pool.get(c) ?? 0;
    if (n) {
      same++;
      pool.set(c, n - 1);
    }
  }
  return Math.max(a.length, b.length) - same <= 3;
}

const GROUP: Record<string, string> = {
  statecaps: 'states',
  vps: 'presidents',
  winter: 'olympics',
  actress: 'actor',
  director: 'picture',
  animated: 'pixar',
  chemistry: 'physics',
  medicine: 'physics',
  zodiac: 'stars',
};

const made: Made[] = [];
function make(l: List, ask: string, filter: string, least = 6) {
  const terms = filter.split(' ');
  // Two year bounds apply to the same year.
  const fit = (e: Entry): Test => {
    const ys = terms.filter((t) => /^y[<>=]/.test(t));
    let r: Test = 2;
    if (ys.length)
      r = e.years.some((y) => ys.every((t) => test(l, { ...e, years: [y] }, t))) ? 2 : 0;
    for (const t of terms) if (!ys.includes(t)) r = Math.min(r, test(l, e, t)) as Test;
    return r;
  };
  const core: Entry[] = [];
  const soft: Entry[] = [];
  const rest: Entry[] = [];
  for (const e of l.entries) {
    const r = fit(e);
    if (r === 2 && !e.extra) core.push(e);
    else if (r > 0) soft.push(e);
    else rest.push(e);
  }
  if (core.length < Math.abs(least)) {
    if (least > 0) complain(`${l.id}: only ${core.length} for "${ask}"`);
    return;
  }
  const all = [...core, ...soft];
  const taken = new Set(all.map((e) => plain(e.name).replace(/ /g, '')));
  const outside = new Set(
    rest.flatMap((e) => [plain(e.name), ...alias(l, e)]).map((a) => a.replace(/ /g, '')),
  );
  const answers = all.map((e) => {
    // A shared short form such as "Bush" still finds the one that fits.
    const more = alias(l, e).filter((a) => !taken.has(a.replace(/ /g, '')));
    return [e.name, ...more].join('|');
  });
  for (const e of all) for (const a of alias(l, e)) taken.add(a.replace(/ /g, ''));
  const mine = [...taken];
  const others: string[] = [];
  if (outside.size)
    for (const e of rest) {
      const forms = [plain(e.name), ...alias(l, e)].filter((a) => !taken.has(a.replace(/ /g, '')));
      const close = forms.filter((a) => mine.some((m) => near(m, a.replace(/ /g, ''))));
      // Familiar outsiders are kept too, for a kinder refusal.
      if (close.length || rest.indexOf(e) < 12) {
        const keep = [plain(e.name), ...close.filter((c) => c !== plain(e.name))].slice(0, 3);
        if (taken.has(keep[0].replace(/ /g, ''))) continue;
        others.push([e.name, ...keep.slice(1)].join('='));
      }
    }
  const p: Made = {
    ask,
    scope: l.scope,
    topic: l.topic,
    answers: answers.slice(0, core.length),
    list: l.id,
    group: GROUP[l.id] ?? l.id,
  };
  if (soft.length) p.also = answers.slice(core.length);
  if (others.length) p.others = others.join('|');
  if (l.strip.length) p.strip = l.strip.join(' ');
  made.push(p);
}

for (const l of lists) {
  for (const [ask, filter] of l.prompts) make(l, ask, filter);
  if (l.starts)
    for (const c of l.starts[1])
      make(l, `Name ${l.starts[0]} that starts with ${c}`, `^${c}`, -l.starts[2]);
}

// Every listed name must lead back to itself.
for (const p of made) {
  const seen = new Set<string>();
  for (const a of p.answers) {
    const k = plain(nameOf(a)).replace(/ /g, '');
    if (seen.has(k)) complain(`${p.ask}: ${nameOf(a)} twice`);
    seen.add(k);
    if (nameOf(a).length > LONGEST) complain(`${nameOf(a)} is too long to type`);
  }
}

if (process.argv.includes('--list'))
  for (const p of made) {
    const n = p.answers.map(nameOf);
    console.log(`${p.ask} [${n.length}] ${n.slice(0, 5).join(', ')} … ${n.slice(-3).join(', ')}`);
  }
if (problems) {
  console.log(`${problems} problems`);
  process.exit(1);
}

// ---------- Deal ----------

const random = await seeded('past-the-obvious');
const days = Math.floor(made.length / ROUNDS);
// Spread each list evenly over the rotation.
const byGroup = new Map<string, Made[]>();
for (const p of random.shuffle(made)) byGroup.set(p.group, [...(byGroup.get(p.group) ?? []), p]);
const slots: Made[][] = Array.from({ length: days }, () => []);
const groups = [...byGroup.values()].sort((a, b) => b.length - a.length);
for (const g of groups) {
  const offset = random.next() * days;
  g.forEach((p, i) => {
    const want = Math.floor(offset + (i * days) / g.length) % days;
    for (const strict of [2, 1, 0]) {
      let placed = false;
      for (let k = 0; k < days && !placed; k++) {
        const s = slots[(want + (k % 2 ? (k + 1) / 2 : days - k / 2)) % days];
        if (s.length >= ROUNDS) continue;
        if (strict > 0 && s.some((o) => o.group === p.group)) continue;
        if (strict > 1 && s.some((o) => o.topic === p.topic)) continue;
        s.push(p);
        placed = true;
      }
      if (placed) break;
    }
  });
}
const files: Record<string, Prompt[]> = {};
slots.forEach((s, i) => {
  // Open with the broadest prompt.
  const order = s.slice().sort((a, b) => b.answers.length - a.answers.length);
  files[dayKey(i)] = readPrompts([order[0], ...random.shuffle(order.slice(1))]).map(
    ({ ask, scope, topic, answers, also, others, strip }) => ({
      ask,
      scope,
      topic,
      answers,
      ...(also ? { also } : {}),
      ...(others ? { others } : {}),
      ...(strip ? { strip } : {}),
    }),
  );
});
console.log(`${made.length} prompts from ${lists.length} lists, ${days} days`);
writeData('past-the-obvious', files);

// Builds the daily sets of Name the Year from name-the-year.txt. Every year
// must appear among the dates Wikidata gives for that article's item or, for
// events in a person's life or a thing's history, in the article's opening.
import { type QuizEvent, ROUNDS } from '../../games/name-the-year/years';
import {
  dayKey,
  intros,
  items,
  resolveTitles,
  seeded,
  snapshot,
  source,
  sparql,
  writeData,
} from './trivia/wiki';

interface Row extends QuizEvent {
  title: string;
}

const rows: Row[] = [];
let topic = '';
for (const line of source('../name-the-year.txt').split('\n')) {
  if (!line.trim() || line.startsWith('#:')) continue;
  if (line.startsWith('# ')) {
    topic = line.slice(2);
    continue;
  }
  const [year, title, event, note] = line.split('|');
  if (!note || !topic) throw new Error(`Bad line: ${line}`);
  rows.push({ year: Number(year), title, event, note, topic });
}

const seen = new Set<string>();
for (const r of rows) {
  if (seen.has(r.title)) throw new Error(`Twice: ${r.title}`);
  seen.add(r.title);
}

// When something happened, began, ended, opened, was published, discovered, or died.
const PROPS =
  'P569 P585 P580 P582 P571 P1619 P577 P575 P1191 P570 P576 P729 P606 P1317 P3999 P1249 P6949 P10135 P5204 P7124 P2031 P2669 P9448 P746 P2754 P1319'.split(
    ' ',
  );
// Terms of office, awards, and notable events carry their dates as qualifiers.
const QUALIFIED = 'P39 P793 P1344 P166 P607 P463 P800'.split(' ');

const found = await snapshot<Record<string, { id: string; years: number[]; said?: number }>>(
  'name-the-year',
  async () => {
    const titles = await resolveTitles(rows.map((r) => r.title));
    const got = await items([...titles.values()]);
    const ids = [...new Set([...got.values()].map((i) => i.id))];
    const years = new Map<string, Set<number>>();
    const list = (pre: string, ps: string[]) => ps.map((p) => `${pre}:${p}`).join(' ');
    const add = (res: Record<string, string>[]) => {
      for (const r of res) {
        if (!years.has(r.x)) years.set(r.x, new Set());
        years.get(r.x)!.add(Number(r.y));
      }
    };
    for (let i = 0; i < ids.length; i += 100) {
      const values = `VALUES ?x { ${list('wd', ids.slice(i, i + 100))} }`;
      add(
        await sparql(`SELECT DISTINCT ?x ?y WHERE { ${values}
          { ${PROPS.map((p) => `{ ?x p:${p}/ps:${p} ?t }`).join(' UNION ')} } BIND(YEAR(?t) AS ?y) }`),
      );
      add(
        await sparql(`SELECT DISTINCT ?x ?y WHERE { ${values}
          { ${QUALIFIED.map((p) => `{ ?x p:${p} ?s }`).join(' UNION ')} }
          VALUES ?q { pq:P580 pq:P582 pq:P585 } ?s ?q ?t. BIND(YEAR(?t) AS ?y) }`),
      );
    }
    const out: Record<string, { id: string; years: number[]; said?: number }> = {};
    for (const r of rows) {
      const it = got.get(titles.get(r.title)!);
      if (it)
        out[r.title] = { id: it.id, years: [...(years.get(it.id) ?? [])].sort((a, b) => a - b) };
    }
    const rest = rows.filter((r) => out[r.title] && !out[r.title].years.includes(r.year));
    const text = await intros(rest.map((r) => titles.get(r.title)!));
    for (const r of rest)
      if (new RegExp(`\\b${r.year}\\b`).test(text.get(titles.get(r.title)!) ?? ''))
        out[r.title].said = r.year;
    return out;
  },
);

let bad = 0;
for (const r of rows) {
  const f = found[r.title];
  if (!f) {
    console.log(`MISSING ${r.year}|${r.title}`);
    bad++;
  } else if (!f.years.includes(r.year) && f.said !== r.year) {
    const near = f.years.slice().sort((a, b) => Math.abs(a - r.year) - Math.abs(b - r.year));
    console.log(`DIFFERS ${r.year}|${r.title}|${f.id} ${near.slice(0, 6).join(' ')}`);
    bad++;
  }
}
if (bad) throw new Error(`${bad} events need checking`);

// Each day takes one event from each era, in mixed order and with mixed topics.
const random = await seeded('name-the-year');
const sorted = rows.slice().sort((x, y) => x.year - y.year);
const days = Math.floor(rows.length / ROUNDS);
const pools = Array.from({ length: ROUNDS }, (_, i) =>
  random.shuffle(sorted.slice(i * days, (i + 1) * days)),
);
const files: Record<string, QuizEvent[]> = {};
for (let d = 0; d < days; d++) {
  const set: Row[] = [];
  for (const p of pools) {
    let k = p.findIndex((r) => !set.some((o) => o.topic === r.topic));
    if (k < 0) k = 0;
    set.push(p.splice(k, 1)[0]);
  }
  files[dayKey(d)] = random
    .shuffle(set)
    .map(({ year, event, note, topic }) => ({ event, year, topic, note }));
}
console.log(`${days} days from ${rows.length} events`);
writeData('name-the-year', files);

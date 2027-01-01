// Builds the questions of Fib Almanac from a ledger of checked facts.
//
//   pnpm puzzles fib-almanac [--yes]            the built-in days
//   pnpm puzzles fib-almanac --refresh          checks every fact against its source again
//   pnpm puzzles fib-almanac --batch <ledger> --out <file> [--id <id>] [--title <t>] [--yes]
//                                               a private batch for /moderation/puzzles
//
// Each question names an English Wikipedia article and patterns its text must
// contain. Doubtful claims also name a second source. The format is at the
// top of fib-almanac.txt.
//
// A private ledger is always checked against its sources. Keep it and its
// batch outside this repository.
import { readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import {
  batchProblem,
  pickDay,
  type SupplyBatch,
  type SupplyDraft,
  type SupplySource,
} from 'zolvery/platform';
import { POOL, type Question, vetQuestion } from '../../games/fib-almanac/fibs';
import { hasLink, hasPhone, unfit } from '../../packages/kit/src/play/screen';
import { slug, wikipediaUrl } from './facts/bank';
import { contested, excluded } from './facts/exclude';
import { dayKey, get, pool, seeded, WRITE, writeData } from './trivia/wiki';

const SLUG = 'fib-almanac';
const BUILT_IN = 'scripts/puzzles/fib-almanac.txt';
const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? undefined : process.argv[i + 1];
};

interface Entry {
  q: Question;
  source: string;
  level: number;
  proof: string[];
  /** Further sources a doubtful claim was confirmed against. */
  more: SupplySource[];
}

const fields = (s: string) => s.split('|').map((x) => x.trim());

function readLedger(file: string): { entries: Entry[]; bad: string[] } {
  const entries: Entry[] = [];
  const bad: string[] = [];
  const blocks = readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l.trim() && !l.startsWith('#'))
    .join('\n')
    .split(/^(?=@ )/m)
    .filter((b) => b.trim());
  for (const b of blocks) {
    const lines = b.trim().split('\n');
    const [source, topic, level = '2'] = fields(lines[0].slice(2));
    const of = (mark: string) =>
      lines.filter((l) => l.startsWith(`${mark} `)).map((l) => l.slice(2).trim());
    const stray = lines.slice(1).find((l) => !/^[?=~+>^] /.test(l));
    try {
      if (stray) throw new Error(`stray line "${stray}"`);
      if (!['1', '2', '3'].includes(level)) throw new Error('level is 1, 2, or 3');
      if (['?', '=', '>', '+'].some((m) => of(m).length !== 1))
        throw new Error('needs one each of ?, =, +, and >');
      const [answer, ...also] = fields(of('=')[0]);
      const q = vetQuestion({
        id: slug(source).slice(0, 60),
        topic,
        ask: of('?')[0],
        answer,
        fibs: of('~'),
        note: of('>')[0],
        also,
      });
      // The question travels with every fib and is screened like one.
      if (unfit(q.ask) || hasLink(q.ask) || hasPhone(q.ask))
        throw new Error('the question would fail screening');
      if (excluded(source, `${q.ask} ${q.answer} ${q.note} ${q.fibs.join(' ')}`))
        throw new Error('touches an excluded subject');
      if (contested(source, q.ask, q.answer, q.note)) throw new Error('names a contested place');
      if (entries.some((e) => e.q.id === q.id)) throw new Error('this source is used twice');
      const proof = of('+')[0].split(' && ');
      for (const p of proof) new RegExp(p, 'i');
      const more = of('^').map((l) => {
        const [label, url = ''] = fields(l);
        if (!url.startsWith('https://')) throw new Error('a second source needs an https address');
        return { label, url };
      });
      entries.push({ q, source, level: Number(level), proof, more });
    } catch (e) {
      bad.push(`${source}: ${(e as Error).message}`);
    }
  }
  return { entries, bad };
}

/** The title and plain text of an English Wikipedia article. */
async function article(title: string): Promise<{ title: string; text: string }> {
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    prop: 'extracts',
    explaintext: '1',
    redirects: '1',
    titles: title,
  });
  const v = await get(`https://en.wikipedia.org/w/api.php?${params}`);
  const p: any = Object.values(v.query.pages)[0];
  return { title: p.title, text: String(p.extract ?? '').replace(/\s+/g, ' ') };
}

async function verify(entries: Entry[]): Promise<string[]> {
  const found = await pool(entries, 4, async (e) => {
    const a = await article(e.source);
    if (!a.text) return `${e.source}: no such article`;
    e.source = a.title;
    const missing = e.proof.filter((p) => !new RegExp(p, 'i').test(a.text));
    return missing.length ? `${e.source}: lacks ${missing.join(' && ')}` : '';
  });
  return found.filter(Boolean);
}

function stop(bad: string[]) {
  if (!bad.length) return;
  console.error(`${bad.length} problems\n${bad.join('\n')}`);
  process.exit(1);
}

const draft = ({ q, source, level, more }: Entry): SupplyDraft => ({
  id: q.id,
  content: { ...q },
  ask: q.ask,
  answer: q.answer,
  detail: `${q.note} Fibs: ${q.fibs.join(' / ')}`,
  group: q.topic,
  level,
  sources: [{ label: `Wikipedia: ${source}`.slice(0, 80), url: wikipediaUrl(source) }, ...more],
});

const ledger = arg('batch');
if (ledger) {
  const out = arg('out');
  if (out && !relative(process.cwd(), resolve(out)).startsWith('..'))
    throw new Error('Write private batches outside the repository');
  const { entries, bad } = readLedger(ledger);
  const known = new Set(readLedger(BUILT_IN).entries.map((e) => e.q.id));
  for (const e of entries) if (known.has(e.q.id)) bad.push(`${e.source}: already built in`);
  stop([...bad, ...(await verify(entries))]);
  const batch: SupplyBatch = {
    id: arg('id') ?? `${SLUG}-1`,
    game: SLUG,
    title: arg('title') ?? 'Fib Almanac questions',
    per: POOL.usual,
    items: entries.map(draft),
  };
  if (entries.length % batch.per)
    console.log(`${entries.length % batch.per} questions will wait as spares`);
  const why = batchProblem(batch);
  if (why) stop([why]);
  console.log(
    `${entries.length} checked questions, ${Math.floor(entries.length / batch.per)} days`,
  );
  if (WRITE && out) {
    writeFileSync(out, `${JSON.stringify(batch, null, 1)}\n`);
    console.log(`Wrote ${out}`);
  } else console.log('Dry run. Add --out <file> --yes to write');
} else {
  const { entries, bad } = readLedger(BUILT_IN);
  stop(bad);
  if (process.argv.includes('--refresh')) stop(await verify(entries));
  const random = await seeded(SLUG);
  let left = random.shuffle(entries).map((e) => ({ ...e, group: e.q.topic }));
  const files: Record<string, Question[]> = {};
  for (let d = 0; left.length >= POOL.usual; d++) {
    const day = pickDay(left, POOL.usual);
    left = left.filter((e) => !day.includes(e));
    files[dayKey(d)] = day.map((e) => e.q);
  }
  if (left.length) stop([`${left.length} questions left over; give a multiple of ${POOL.usual}`]);
  console.log(`${Object.keys(files).length} days from ${entries.length} questions`);
  writeData(SLUG, files);
}

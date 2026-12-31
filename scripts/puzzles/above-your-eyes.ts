// Checks the decks of Above Your Eyes in above-your-eyes.txt and writes
// games/above-your-eyes/cards.txt. Named things, people, and places must have
// an English Wikipedia article of the right kind that enough people read.
// Everyday words and sayings may instead be found in Wiktionary. Actions to
// mime are checked for length and repeats only.
// `pnpm puzzles above-your-eyes` reports; `--yes` writes; `--refresh` fetches again.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cardKey, LONGEST, writeDecks } from '../../games/above-your-eyes/decks';
import { contested, excluded } from './facts/exclude';
import { format, get, items, pool, resolveTitles, snapshot, views, WRITE } from './trivia/wiki';

interface Kind {
  /** What the article's short description should mention. */
  about?: RegExp;
  /** Titles to try after the bare name. */
  try?: string[];
  /** Least thousands of views in 60 days, and least Wikipedia languages. */
  views?: number;
  links?: number;
  /** Everyday words: a Wiktionary entry is enough, and popularity is not measured. */
  common?: boolean;
  place?: boolean;
}

const KINDS: Record<string, Kind> = {
  animal: { common: true },
  food: { common: true },
  job: { common: true },
  thing: { common: true },
  clothes: { common: true },
  sport: { common: true, try: ['(sport)'] },
  game: { common: true, try: ['(game)', '(video game)', '(board game)', '(card game)'] },
  nature: { common: true },
  vehicle: { common: true },
  myth: { common: true, try: ['(mythology)', '(folklore)'] },
  act: {},
  saying: {},
  film: { about: /film|movie/i, try: ['(film)'], views: 15, links: 15 },
  cartoon: {
    about: /anim|cartoon|series|film|show|manga|comic|franchise|anime|television|puppet|special/i,
    try: ['(film)', '(TV series)'],
    views: 8,
    links: 5,
  },
  tv: {
    about: /series|show|television|sitcom|program|soap|miniseries|franchise|drama|comedy|TV/i,
    try: ['(TV series)', '(American TV series)', '(British TV series)', '(game show)'],
    views: 12,
    links: 5,
  },
  character: {
    about:
      /character|fictional|superhero|villain|comic|cartoon|protagonist|figure|legend|folk|fairy|tale|myth|hero|king|knight|wizard|mascot|muppet|puppet|monster|kaiju|franchise|series|novel|play|book|robot|droid|alien|species|duo|nursery|rhyme|detective|vampire|creature|dog|cat|bear|mouse|rabbit|witch|princess|god|warrior|spy|agent|person|story|stories|literary|animated|film|television|video game|Disney|Marvel|DC|Star Wars|Harry Potter/i,
    try: ['(character)', '(Disney)', '(Marvel Comics)'],
    views: 5,
    links: 5,
  },
  star: { try: ['(actor)', '(actress)'], views: 40, links: 15 },
  music: {
    about:
      /sing|music|band|group|rapp|duo|trio|song|DJ|compos|pianist|cellist|violin|conduct|record|producer|pop|rock|jazz|tenor|soprano|guitar|saxophon|entertainer|act|quartet|ensemble|hip hop|K-pop|vocal|idol|orchestra|violinist|trumpeter|drummer/i,
    try: ['(band)', '(singer)', '(musician)', '(group)'],
    views: 18,
    links: 20,
  },
  song: {
    about:
      /song|single|ballad|carol|rhyme|anthem|hymn|track|lullaby|music|composition|tune|aria|chant|standard|hit/i,
    try: ['(song)'],
    views: 4,
    links: 5,
  },
  history: { about: /./, views: 20, links: 35 },
  athlete: { views: 25, links: 15 },
  country: { about: /country|state|nation|republic|kingdom|island/i, place: true },
  city: { about: /./, views: 15, links: 50, place: true },
  place: { about: /./, views: 10, links: 25, place: true },
  book: {
    about:
      /novel|book|play|poem|poetry|novella|stor|series|tragedy|comedy|epic|memoir|work|autobiograph|tale|fable|treatise|text|trilogy|collection|saga|drama|fiction|children|comic|publication|reference|essay|writing|literature|classic|romance|thriller|mystery|fantasy|by /i,
    try: ['(novel)', '(book)', '(play)'],
    views: 6,
    links: 4,
  },
};

interface Entry {
  name: string;
  title?: string;
  sure: boolean;
}
interface Deck {
  id: string;
  name: string;
  hint: string;
  kind: string;
  entries: Entry[];
}

const decks: Deck[] = [];
for (const raw of readFileSync('scripts/puzzles/above-your-eyes.txt', 'utf8').split('\n')) {
  const line = raw.trim();
  if (!line || line.startsWith('//')) continue;
  if (line.startsWith('==')) {
    const [id, name, hint, kind] = line
      .slice(2)
      .split('|')
      .map((x) => x.trim());
    if (!KINDS[kind]) throw new Error(`Unknown kind ${kind}`);
    decks.push({ id, name, hint, kind, entries: [] });
    continue;
  }
  for (const part of line.split(';')) {
    let text = part.trim();
    if (!text) continue;
    const sure = text.endsWith(' !');
    if (sure) text = text.slice(0, -2).trim();
    const at = text.indexOf(' @');
    decks.at(-1)!.entries.push({
      name: at < 0 ? text : text.slice(0, at),
      title: at < 0 ? undefined : text.slice(at + 2),
      sure,
    });
  }
}

/** Each article as one line: `views|languages|article|description`. */
interface Snapshot {
  wiki: Record<string, string>;
  /** Entries found in Wiktionary, joined by `;`. */
  words: string;
}

const keyOf = (d: Deck, e: Entry) => `${d.kind}:${e.title ?? e.name}`;
const fits = (k: Kind, about: string) =>
  !/disambiguation|topics referred to by the same term/i.test(about) &&
  (!k.about || k.about.test(about));

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
function candidates(k: Kind, e: Entry): string[] {
  if (e.title) return [e.title];
  const n = cap(e.name);
  return [n, ...(k.try ?? []).map((t) => `${n} ${t}`)];
}

function spellings(name: string): string[] {
  const low = name.toLowerCase();
  const bare = low.replace(/^(the|a|an) /, '');
  const forms = [low, name, bare, bare.replace(/someone's/g, "one's")];
  if (low.endsWith('ies')) forms.push(`${low.slice(0, -3)}y`);
  if (low.endsWith('es')) forms.push(low.slice(0, -2));
  if (low.endsWith('s')) forms.push(low.slice(0, -1));
  return [...new Set(forms)];
}

async function wiktionary(words: string[]): Promise<Set<string>> {
  const unique = [...new Set(words)];
  const batches: string[][] = [];
  for (let i = 0; i < unique.length; i += 50) batches.push(unique.slice(i, i + 50));
  const have = new Set<string>();
  await pool(batches, 3, async (batch) => {
    const q = new URLSearchParams({ format: 'json', action: 'query', titles: batch.join('|') });
    const v = await get(`https://en.wiktionary.org/w/api.php?${q}`);
    for (const p of Object.values<any>(v.query?.pages ?? {}))
      if (p.missing === undefined && p.invalid === undefined) have.add(p.title);
  });
  return have;
}

const snap = await snapshot<Snapshot>('above-your-eyes', async () => {
  const asked: { d: Deck; e: Entry; c: string[] }[] = [];
  for (const d of decks) {
    if (d.kind === 'act') continue;
    for (const e of d.entries) asked.push({ d, e, c: candidates(KINDS[d.kind], e) });
  }
  const titles = await resolveTitles(asked.flatMap((a) => a.c));
  const found = await items([...new Set(titles.values())]);
  const chosen = new Map<string, { title: string; about: string; links: number }>();
  for (const { d, e, c } of asked) {
    const all = c.map((t) => found.get(titles.get(t)!)).filter((i) => !!i);
    const best = all.find((i) => fits(KINDS[d.kind], i.about)) ?? all[0];
    if (best) chosen.set(keyOf(d, e), best);
  }
  const measured = asked
    .filter(({ d }) => KINDS[d.kind].views)
    .map(({ d, e }) => chosen.get(keyOf(d, e))?.title ?? '');
  const seen = await views(measured);
  const wiki: Record<string, string> = {};
  for (const [k, i] of chosen) {
    const kind = KINDS[k.slice(0, k.indexOf(':'))];
    const plain = kind.common || k.startsWith('saying:');
    wiki[k] = plain
      ? `0|0|${i.title}|`
      : `${Math.round(seen.get(i.title) ?? 0)}|${i.links}|${i.title}|${i.about}`;
  }
  const look = asked.filter(({ d }) => KINDS[d.kind].common || d.kind === 'saying');
  const have = await wiktionary(look.flatMap(({ e }) => spellings(e.title ?? e.name)));
  const words = look
    .filter(({ e }) => spellings(e.title ?? e.name).some((s) => have.has(s)))
    .map(({ e }) => e.title ?? e.name);
  return { wiki, words: [...new Set(words)].join(';') };
});

if (process.argv.includes('--refresh'))
  format('scripts/puzzles/trivia/above-your-eyes.snapshot.json');

const words = new Set(snap.words.split(';'));
const unpack = (line: string | undefined): [string, string, number, number] | undefined => {
  if (!line) return undefined;
  const [v, links, title, ...about] = line.split('|');
  return [title, about.join('|'), Number(v), Number(links)];
};
/** Takes out harmless words that the shared exclusions match inside. */
const harmless = (s: string) => s.replace(/heroines?\b|trumpet|ssex|bahamas|armstrong/gi, '');
let problems = 0;
const complain = (d: Deck, e: Entry, why: string) => {
  problems++;
  console.log(`  ${d.id}: ${e.name} — ${why}`);
};

const out = decks.map((d) => {
  const k = KINDS[d.kind];
  const names = new Set<string>();
  const articles = new Map<string, string>();
  const kept: string[] = [];
  for (const e of d.entries) {
    const key = cardKey(e.name);
    if (names.has(key)) {
      complain(d, e, 'listed twice');
      continue;
    }
    names.add(key);
    if (e.name.length > LONGEST) {
      complain(d, e, 'too long');
      continue;
    }
    if (d.kind === 'act') {
      kept.push(e.name);
      continue;
    }
    const f = unpack(snap.wiki[keyOf(d, e)]);
    const word = words.has(e.title ?? e.name);
    let why = '';
    if (d.kind === 'saying') {
      if (!word && !f) why = 'not in Wiktionary or Wikipedia';
    } else if (k.common) {
      if (!word && !f) why = 'not found';
      else if (f && articles.has(f[0])) why = `same article as ${articles.get(f[0])}`;
      if (f && !why) articles.set(f[0], e.name);
    } else if (!f) why = 'no article';
    else if (!fits(k, f[1])) why = `odd article "${f[0]}": ${f[1]}`;
    else if (excluded(harmless(e.name), harmless(f[1])) || excluded(harmless(f[0])))
      why = `excluded: ${f[1]}`;
    else if (k.place && contested(e.name, f[0])) why = 'contested place';
    else if (articles.has(f[0])) why = `same article as ${articles.get(f[0])}`;
    else articles.set(f[0], e.name);
    if (why && !e.sure) {
      complain(d, e, why);
      continue;
    }
    const [, , v, links] = f ?? ['', '', 0, 0];
    if (!e.sure && ((k.views && v < k.views) || (k.links && links < k.links))) {
      if (process.argv.includes('--list'))
        console.log(`  ${d.id}: ${e.name} dropped (${v}k, ${links})`);
      continue;
    }
    kept.push(e.name);
  }
  return { id: d.id, name: d.name, hint: d.hint, cards: kept };
});

for (const d of out) console.log(`${d.name}: ${d.cards.length}`);
const total = out.reduce((n, d) => n + d.cards.length, 0);
const distinct = new Set(out.flatMap((d) => d.cards.map(cardKey))).size;
const text = writeDecks(out);
console.log(
  `${out.length} decks, ${total} cards, ${distinct} distinct, ${Math.round(Buffer.byteLength(text) / 1024)} KB`,
);
if (problems) {
  console.log(`${problems} problems`);
  process.exit(1);
}
if (WRITE) {
  mkdirSync('games/above-your-eyes', { recursive: true });
  writeFileSync('games/above-your-eyes/cards.txt', text);
  console.log('Wrote games/above-your-eyes/cards.txt');
} else console.log('Dry run. Add --yes to write.');

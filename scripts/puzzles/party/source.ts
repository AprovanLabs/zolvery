// A shared supply of prompts for in-person party games. Each game's generator
// picks what suits it and writes the game's own bank:
//
//   const decks = partyDecks({ use: 'act' });
//   writeBank('my-game', decks);
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import {
  LONGEST_PROMPT,
  type PromptDeck,
  type PromptEntry,
  promptKey,
  writePrompts,
} from '../../../packages/kit/src/play/party';
import { excluded } from '../facts/exclude';

/** The checked cards of Above Your Eyes, written by `pnpm puzzles above-your-eyes`. */
const CHECKED = 'games/above-your-eyes/cards.txt';
const TAGGED = 'scripts/puzzles/party/prompts.txt';

/** How a prompt can be played. */
export type PromptUse = 'act' | 'describe' | 'draw';

export interface SourcePrompt {
  text: string;
  uses: PromptUse[];
  /** 1 easy, 2 medium, 3 hard. */
  level: number;
}

export interface SourceDeck {
  id: string;
  name: string;
  hint: string;
  figure: string;
  prompts: SourcePrompt[];
}

const FIGURES: Record<string, string> = {
  animals: 'cat',
  food: 'mushroom',
  treats: 'fruit',
  jobs: 'key',
  home: 'house',
  clothes: 'gem',
  sports: 'disc',
  games: 'pawn',
  act: 'face',
  sayings: 'bulb',
  movies: 'eye',
  cartoons: 'cloud',
  tv: 'square',
  characters: 'shield',
  stars: 'star',
  music: 'heart',
  songs: 'wave',
  history: 'crown',
  athletes: 'bolt',
  countries: 'flag',
  cities: 'tower',
  landmarks: 'mountain',
  outdoors: 'tree',
  vehicles: 'boat',
  myths: 'ghost',
  books: 'moon',
};

const lines = (file: string) =>
  readFileSync(file, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('//'));
const head = (line: string) =>
  line
    .slice(2)
    .split('|')
    .map((x) => x.trim());

/** Every checked deck of Above Your Eyes, famous people and titles included. */
export function checkedDecks(): SourceDeck[] {
  const out: SourceDeck[] = [];
  for (const line of lines(CHECKED)) {
    if (line.startsWith('==')) {
      const [id, name, hint] = head(line);
      out.push({ id, name, hint, figure: FIGURES[id] ?? 'question', prompts: [] });
    } else {
      const d = out[out.length - 1];
      d.prompts.push({
        text: line.split('=')[0],
        uses: d.id === 'act' ? ['act', 'describe'] : ['describe'],
        level: 2,
      });
    }
  }
  return out;
}

/** Everyday prompts tagged for acting, describing, and drawing, without brands or famous names. */
export function taggedDecks(): SourceDeck[] {
  const known = new Set(checkedDecks().flatMap((d) => d.prompts.map((p) => promptKey(p.text))));
  const out: SourceDeck[] = [];
  let seen = new Map<string, SourcePrompt>();
  let uses: PromptUse[] = ['describe'];
  let level = 1;
  for (const line of lines(TAGGED)) {
    if (line.startsWith('==')) {
      const [id, name, figure] = head(line);
      out.push({ id, name, hint: '', figure, prompts: [] });
      seen = new Map();
      continue;
    }
    if (line.startsWith('---')) {
      const parts = line.slice(3).trim().split(/\s+/);
      level = Number(parts.pop());
      if (![1, 2, 3].includes(level) || parts.some((p) => p !== 'act' && p !== 'draw'))
        throw new Error(`Bad tag line: ${line}`);
      uses = ['describe', ...(parts as PromptUse[])];
      continue;
    }
    for (const raw of line.split(';')) {
      const part = raw.trim();
      if (!part) continue;
      const fresh = part.startsWith('+');
      const text = fresh ? part.slice(1) : part;
      const k = promptKey(text);
      if (!fresh && !known.has(k)) throw new Error(`"${text}" is not a checked prompt`);
      const was = seen.get(k);
      if (was) {
        for (const u of uses) if (!was.uses.includes(u)) was.uses.push(u);
        continue;
      }
      const p = { text, uses: [...uses], level };
      seen.set(k, p);
      out[out.length - 1].prompts.push(p);
    }
  }
  return out;
}

export interface Pick {
  use?: PromptUse;
  /** Deck ids to take, in order. Defaults to all. */
  decks?: readonly string[];
  levels?: readonly number[];
  /** Where to look. Defaults to `taggedDecks()`. */
  from?: SourceDeck[];
  /** Hints by deck id. */
  hints?: Record<string, string>;
  /** Keeps each prompt's level in the bank. */
  leveled?: boolean;
  /** Longest prompt. Defaults to `LONGEST_PROMPT`. */
  longest?: number;
  keep?: (p: SourcePrompt, deck: SourceDeck) => boolean;
}

/** Decks of the prompts that fit, ready for `writeBank`. */
export function partyDecks(o: Pick = {}): (PromptDeck & { prompts: (string | PromptEntry)[] })[] {
  const from = o.from ?? taggedDecks();
  const decks = o.decks
    ? o.decks.map((id) => {
        const d = from.find((x) => x.id === id);
        if (!d) throw new Error(`No deck ${id}`);
        return d;
      })
    : from;
  return decks
    .map((d) => {
      const fit = d.prompts.filter(
        (p) =>
          (!o.use || p.uses.includes(o.use)) &&
          (!o.levels || o.levels.includes(p.level)) &&
          p.text.length <= (o.longest ?? LONGEST_PROMPT) &&
          (!o.keep || o.keep(p, d)),
      );
      if (o.leveled) fit.sort((a, b) => a.level - b.level);
      return {
        id: d.id,
        name: d.name,
        hint: o.hints?.[d.id] ?? d.hint,
        figure: d.figure,
        prompts: fit.map((p) => (o.leveled ? { text: p.text, level: p.level } : p.text)),
      };
    })
    .filter((d) => d.prompts.length);
}

/**
 * Reads a hand-written list for one game. `== id | name | hint | figure` opens
 * a deck and `--- 2` sets a level. Prompts are split by ";" or lines, and
 * `Kayak|Canoe` is a pair.
 */
export function readList(file: string): (PromptDeck & { prompts: PromptEntry[] })[] {
  const out: (PromptDeck & { prompts: PromptEntry[] })[] = [];
  let level = 1;
  for (const line of lines(file)) {
    if (line.startsWith('==')) {
      const [id, name, hint = '', figure = ''] = head(line);
      out.push({ id, name, hint, figure, prompts: [] });
      level = 1;
    } else if (line.startsWith('---')) level = Number(line.slice(3));
    else {
      if (!out.length) out.push({ id: 'all', name: 'All prompts', prompts: [] });
      for (const part of line.split(';')) {
        const [text, pair, ...more] = part.split('|').map((x) => x.trim());
        if (!text) continue;
        out[out.length - 1].prompts.push({
          text,
          level,
          ...(pair !== undefined && { pair }),
          ...(more.length && { more }),
        });
      }
    }
  }
  return out;
}

const harmless = (s: string) =>
  s.replace(/heroines?\b|trumpet|ssex|bahamas|armstrong|shooting (a|an|star)|therapist/gi, '');

/**
 * What is wrong with a set of decks: long, repeated, malformed, or excluded
 * prompts. With `notes`, fields after the first describe the prompt and are
 * left to the caller to check.
 */
export function bankProblems(
  decks: readonly PromptDeck[],
  { longest = LONGEST_PROMPT, pairs = false, notes = false, allow = [] as readonly string[] } = {},
): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  for (const d of decks) {
    if (!/^[a-z0-9-]+$/.test(d.id) || d.id === 'mix') out.push(`Bad deck id "${d.id}"`);
    if (ids.has(d.id)) out.push(`Deck ${d.id} listed twice`);
    ids.add(d.id);
    const seen = new Set<string>();
    for (const p of d.prompts) {
      const e: PromptEntry = typeof p === 'string' ? { text: p } : p;
      const parts = [e.text, ...(e.pair === undefined || notes ? [] : [e.pair])];
      const say = (why: string) => out.push(`${d.id}: ${parts.join('|')} — ${why}`);
      if (pairs && !e.pair) say('needs a pair');
      if (e.pair !== undefined && promptKey(e.pair) === promptKey(e.text)) say('both halves match');
      if (e.level !== undefined && !(Number.isInteger(e.level) && e.level > 0)) say('bad level');
      const rest = notes && e.pair !== undefined ? [e.pair] : [];
      for (const t of [...parts, ...rest, ...(e.more ?? [])]) {
        if (!t.trim()) say('empty');
        if (/[|=\n]/.test(t) || /^(---|\/\/)/.test(t)) say('holds a reserved mark');
      }
      for (const t of parts) {
        if (t.length > longest) say(`longer than ${longest}`);
        if (excluded(harmless(t)) && !allow.includes(t)) say('excluded');
      }
      const k = parts.map(promptKey).sort().join('|');
      if (seen.has(k)) say('listed twice');
      seen.add(k);
    }
  }
  return out;
}

/** Checks decks, reports counts, and with `--yes` writes `games/<slug>/<file>`. */
export function writeBank(
  slug: string,
  decks: readonly PromptDeck[],
  o: Parameters<typeof bankProblems>[1] & { file?: string } = {},
): string {
  const problems = bankProblems(decks, o);
  for (const p of problems) console.log(`  ${p}`);
  const all = new Set<string>();
  for (const d of decks) {
    console.log(`${d.name}: ${d.prompts.length}`);
    for (const p of d.prompts)
      all.add(promptKey(typeof p === 'string' ? p : [p.text, p.pair, ...(p.more ?? [])].join('|')));
  }
  const text = writePrompts(decks);
  console.log(
    `${decks.length} decks, ${all.size} distinct prompts, ${Math.round(Buffer.byteLength(text) / 1024)} KB`,
  );
  if (problems.length) {
    console.log(`${problems.length} problems`);
    process.exit(1);
  }
  const file = `games/${slug}/${o.file ?? 'prompts.txt'}`;
  if (process.argv.includes('--yes')) {
    mkdirSync(`games/${slug}`, { recursive: true });
    writeFileSync(file, text);
    console.log(`Wrote ${file}`);
  } else console.log(`Dry run. Add --yes to write ${file}`);
  return text;
}

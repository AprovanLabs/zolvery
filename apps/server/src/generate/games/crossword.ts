import type { Generator, Random } from 'zolvery/platform';
import { layout, nameOf, spell } from '../../../../../games/crossword/crossword';
import { type Content, clues, count, read, rowsAt } from '../../../../../games/crossword/puzzles';

const SIZE = 5;
/** Words tried while filling one grid, which bounds the work. */
const STEPS = 600;
const ATTEMPTS = 40;
/** Days whose words a new grid avoids. */
const REST = 10;
const LONGEST = 70;
/** Share of clues a blind solver must get. */
const FAIR = 0.7;

const KNOWN = clues();
/** Words of one length, indexed by position and letter. */
interface Lexicon {
  words: string[];
  /** `at[position][letter]` lists indexes into `words`. */
  at: number[][][];
}
const code = (c: string) => c.charCodeAt(0) - 97;
const LEXICONS = new Map<number, Lexicon>();
for (const w of KNOWN.keys()) {
  let lex = LEXICONS.get(w.length);
  if (!lex) {
    lex = { words: [], at: [...w].map(() => Array.from({ length: 26 }, () => [])) };
    LEXICONS.set(w.length, lex);
  }
  const n = lex.words.push(w) - 1;
  [...w].forEach((c, i) => {
    lex.at[i][code(c)].push(n);
  });
}
const BANK = Array.from({ length: count() }, (_, i) => rowsAt(i).join(''));
const BANKED = new Set(BANK);
// Kept with repeats, so shapes that fill well come up more often.
const SHAPES = BANK.map((s) => s.replace(/[a-z]/g, '.'));

const slotsOf = (s: string) => layout(s, SIZE, SIZE).entries;
const wordsOf = (s: string) => slotsOf(s).map((e) => spell(s, e));

const plural = (a: string, b: string) =>
  a.startsWith(b) &&
  ((a.length === b.length + 1 && a.endsWith('s')) ||
    (a.length === b.length + 2 && a.endsWith('es')));
/** Whether two words are forms of one another, such as "ace" and "aces". */
const kin = (a: string, b: string) => a === b || plural(a, b) || plural(b, a);

/** Fills one shape, trying lower-ranked words first, or returns null when the search runs out. */
function fill(shape: string, rank: Map<string, number>, steps: number, first?: string) {
  const slots = slotsOf(shape).map((e) => e.cells);
  const cells = [...shape];
  const used: (string | null)[] = slots.map(() => null);

  /** Words that fit slot `k`, stopping after `most`. */
  const fits = (k: number, most: number) => {
    const at = slots[k];
    const lex = LEXICONS.get(at.length)!;
    let from: number[] | null = null;
    for (let i = 0; i < at.length; i++) {
      const c = cells[at[i]];
      if (c === '.') continue;
      const l = lex.at[i][code(c)];
      if (!from || l.length < from.length) from = l;
    }
    const out: string[] = [];
    const total = from ? from.length : lex.words.length;
    next: for (let n = 0; n < total; n++) {
      const w = lex.words[from ? from[n] : n];
      for (let i = 0; i < at.length; i++) {
        const c = cells[at[i]];
        if (c !== '.' && c !== w[i]) continue next;
      }
      for (const u of used) if (u !== null && kin(u, w)) continue next;
      out.push(w);
      if (out.length > most) break;
    }
    return out;
  };
  const place = (k: number, w: string) => {
    const before = slots[k].map((i) => cells[i]);
    slots[k].forEach((i, n) => {
      cells[i] = w[n];
    });
    used[k] = w;
    if (search()) return true;
    used[k] = null;
    slots[k].forEach((i, n) => {
      cells[i] = before[n];
    });
    return false;
  };
  const search = (): boolean => {
    let best = -1;
    let options: string[] = [];
    for (let k = 0; k < slots.length; k++) {
      if (used[k]) continue;
      const o = fits(k, best < 0 ? Number.POSITIVE_INFINITY : options.length);
      if (!o.length) return false;
      if (best < 0 || o.length < options.length) {
        best = k;
        options = o;
      }
    }
    if (best < 0) return true;
    options.sort((x, y) => rank.get(x)! - rank.get(y)!);
    for (const w of options) {
      if (--steps < 0) return false;
      if (place(best, w)) return true;
    }
    return false;
  };

  if (first) {
    const open = slots.flatMap((s, k) => (s.length === first.length ? [k] : []));
    if (!open.length) return null;
    const k = open[Math.floor((rank.get(shape) ?? 0) * open.length)];
    return place(k, first) ? cells.join('') : null;
  }
  return search() ? cells.join('') : null;
}

/** The solution of stored content, or null for content of another shape. */
function solutionOf(c: Content): string | null {
  try {
    const p = read(c);
    return p.rows === SIZE && p.cols === SIZE ? p.solution : null;
  } catch {
    return null;
  }
}

const rested = (recent: Content[]) =>
  new Set(recent.slice(0, REST).flatMap((c) => wordsOf(solutionOf(c) ?? '#'.repeat(25))));

/** Builds a new grid from the word list, preferring `liked` words. */
export async function build(random: Random, recent: Content[], liked: string[] = []) {
  const avoid = rested(recent);
  const seen = new Set(recent.map(solutionOf));
  const rank = new Map<string, number>();
  for (const w of KNOWN.keys())
    rank.set(w, random.next() + (liked.includes(w) ? -1 : avoid.has(w) ? 1 : 0));
  for (let i = 0; i < ATTEMPTS; i++) {
    // Let requests through between attempts.
    await new Promise((ok) => setImmediate(ok));
    const first = i < 12 && liked.length ? liked[i % liked.length] : undefined;
    const shape = random.pick(SHAPES);
    rank.set(shape, random.next());
    const s = fill(shape, rank, STEPS * (1 + Math.floor(i / 10)), first);
    if (s && !BANKED.has(s) && !seen.has(s)) return s;
  }
  throw new Error("Couldn't fill a new grid");
}

const tidy = (c: string) =>
  c.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
const plain = (c: string) =>
  c
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Whether a clue gives its answer away. */
function leaks(word: string, clue: string) {
  const stem = word.length >= 4 && word.endsWith('s') ? word.slice(0, -1) : word;
  return plain(clue)
    .split(' ')
    .some((t) => kin(t, word) || (stem.length >= 4 && t.startsWith(stem)));
}

function parts(c: Content) {
  const p = read(c);
  if (p.rows !== SIZE || p.cols !== SIZE) throw new Error('The grid must be 5 by 5');
  const entries = slotsOf(p.solution);
  return entries.map((e, i) => ({ name: nameOf(e), word: spell(p.solution, e), clue: p.clues[i] }));
}

const LEVELS = [
  'gentle and straightforward, with no wordplay',
  'gentle and straightforward, with no wordplay',
  'straightforward, with at most one playful clue',
  'straightforward, with at most one playful clue',
  'moderate, with at most two playful clues',
  'moderate, with at most two playful clues',
  'moderate, with at most three playful clues',
];
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const generator: Generator<Content> = {
  budget: 1,
  ahead: 3,
  tries: 3,
  effort: 'medium',
  maxOutput: 5000,
  solve: true,
  brief: `A 5 by 5 American-style mini crossword that takes a few minutes. The grid is already filled. You write one clue for each answer.
- Each clue is one line of plain text, at most ${LONGEST} characters, usually under 50. No trailing period. End a clue with "?" only when it uses wordplay.
- Match the answer's part of speech, tense, and number. A clue for a plural is plural.
- Never use the answer, or a form of it, in its clue, and avoid using other answers from the grid.
- Be clear before being clever. A casual solver should get most clues on the first read. Skip strained puns, riddles, and fussy qualifications.
- Prefer evergreen clues. Don't refer to other clues by number.
- Write fresh clues. The reference clue beside each answer shows one meaning; choose another meaning or another angle.
- Use ___ for a blank in a fill-in clue.`,
  criteria:
    'a clue is factually wrong, points to a different word than its answer, mismatches tense or number, gives away its answer, or is too obscure for a casual solver.',

  async make({ day, random, recent, memo, ask }) {
    const weekday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
    let s: string | undefined = memo.get('grid');
    const earlier: Map<string, string> | undefined = memo.get('clues');
    if (!s) {
      const avoid = rested(recent);
      const offer = random
        .shuffle(LEXICONS.get(5)!.words.filter((w) => !avoid.has(w)))
        .slice(0, 60);
      const picked = await ask(
        `Choose 6 words from this list to anchor a crossword for ${WEEKDAYS[weekday]}, ${day}. Favor lively, familiar words, and ones that suit the season or time of year when any do. Pick words that don't all share one topic.\n\n${offer.join(' ')}\n\nAnswer with {"words": ["...", ...]}.`,
        { sample: { words: offer.slice(0, 6) }, maxOutput: 1500, effort: 'low' },
      );
      const liked: string[] = Array.isArray(picked?.words)
        ? [...new Set<string>(picked.words.map((w: unknown) => String(w).toLowerCase().trim()))]
            .filter((w) => offer.includes(w))
            .slice(0, 8)
        : [];
      s = await build(random, recent, liked);
      memo.set('grid', s);
    }
    const words = wordsOf(s);
    const before = new Map<string, string[]>();
    for (const c of recent)
      if (solutionOf(c))
        for (const p of parts(c)) before.set(p.word, [...(before.get(p.word) ?? []), p.clue]);
    const list = words
      .map((w) => `${w.toUpperCase()}: ${[...KNOWN.get(w)!, ...(before.get(w) ?? [])].join(' / ')}`)
      .join('\n');
    const answer = await ask(
      `This puzzle runs on a ${WEEKDAYS[weekday]}. Make the clues ${LEVELS[weekday]}.\n\nAnswers, each with clues already used:\n${list}\n\n${
        earlier
          ? `Your previous clues were:\n${[...earlier].map(([w, c]) => `${w.toUpperCase()}: ${c}`).join('\n')}\n\nKeep the good ones and rewrite the weak ones.\n\n`
          : ''
      }Answer with {"clues": {"${words[0].toUpperCase()}": "...", ...}} covering every answer.`,
      {
        sample: {
          clues: Object.fromEntries(
            words.map((w) => [w, `Sample clue for ${w.length} letters, ${random.int(1000, 9999)}`]),
          ),
        },
      },
    );
    const given = new Map<string, string>();
    if (answer?.clues && typeof answer.clues === 'object')
      for (const [w, c] of Object.entries(answer.clues))
        if (typeof c === 'string') given.set(w.toLowerCase().trim(), tidy(c));
    memo.set('clues', given);
    const out: Content = {
      grid: Array.from({ length: SIZE }, (_, r) => s.slice(r * SIZE, r * SIZE + SIZE)),
      across: [],
      down: [],
    };
    slotsOf(s).forEach((e, i) => {
      const c = given.get(words[i]);
      if (!c) throw new Error(`There is no clue for ${words[i].toUpperCase()}`);
      (e.down ? out.down : out.across).push(c);
    });
    return out;
  },

  check(c, recent) {
    const all = parts(c);
    const s = read(c).solution;
    if (BANKED.has(s)) throw new Error('That grid is a built-in puzzle');
    if (recent.some((r) => solutionOf(r) === s)) throw new Error('That grid ran recently');
    const old = new Set(
      recent.flatMap((r) => (solutionOf(r) ? parts(r) : [])).map((p) => plain(p.clue)),
    );
    const seen = new Set<string>();
    all.forEach(({ word, clue }, i) => {
      const W = word.toUpperCase();
      if (!KNOWN.has(word)) throw new Error(`${W} is not in the word list`);
      if (all.slice(0, i).some((o) => kin(o.word, word))) throw new Error(`${W} appears twice`);
      if (clue.length < 2 || clue.length > LONGEST)
        throw new Error(`The clue for ${W} must be 2 to ${LONGEST} characters`);
      if (/[\n<>*`]/.test(clue))
        throw new Error(`The clue for ${W} must be one line of plain text`);
      if (leaks(word, clue)) throw new Error(`The clue "${clue}" gives away ${W}`);
      const k = plain(clue);
      if (seen.has(k)) throw new Error(`Two answers share the clue "${clue}"`);
      if (old.has(k) || KNOWN.get(word)!.some((o) => plain(o) === k))
        throw new Error(`The clue "${clue}" for ${W} was used before`);
      seen.add(k);
    });
  },

  describe: (c) =>
    `${c.grid.join('\n').toUpperCase()}\n\n${parts(c)
      .map((p) => `${p.name}: ${p.word.toUpperCase()} = ${p.clue}`)
      .join('\n')}`,

  // Each clue comes with one letter, as a crossing would give.
  quiz(c) {
    const all = parts(c);
    const pattern = (w: string) =>
      [...w].map((l, i) => (i === 0 ? l.toUpperCase() : '_')).join(' ');
    return {
      prompt: `Solve each crossword clue. The pattern shows the number of letters and the first one.\n\n${all
        .map((p, i) => `${i + 1}. ${p.clue} (${pattern(p.word)})`)
        .join('\n')}\n\nAnswer with {"answers": ["...", ...]}, one word per clue in order.`,
      sample: { answers: all.map((p) => p.word) },
      grade(a) {
        const got: unknown[] = Array.isArray(a?.answers) ? a.answers : [];
        const missed = all.filter(
          (p, i) =>
            String(got[i] ?? '')
              .toLowerCase()
              .trim() !== p.word,
        );
        if (all.length - missed.length < all.length * FAIR)
          throw new Error(
            `A solver couldn't get these clues: ${missed.map((p) => `${p.word.toUpperCase()} ("${p.clue}")`).join(', ')}`,
          );
      },
    };
  },
};

export default generator;

// How a line is put together from what a player wrote and its fixed ending,
// what makes a poem fit to enter, and the advice shown while writing.
import { cleanText, foldText, type TextLimits, textProblem } from 'zolvery';

export const LINES = 4;
/** Most characters written before an ending. */
export const LONGEST = 60;
export const MOST_WORDS = 14;
/** Fewest words written across the whole poem. */
export const FEWEST_WORDS = 10;
const MOST_MARKS = 4;

export const LIMITS: TextLimits = { longest: LONGEST, words: MOST_WORDS, noun: 'line' };
const WHOLE: TextLimits = { longest: 120, words: MOST_WORDS + 2, noun: 'line' };

export interface Line {
  /** What the player wrote before the ending. */
  lead: string;
  /** Between the lead and the ending: a space, or nothing after a hyphen. */
  gap: string;
  /** A quote or bracket that opens right before the ending. */
  open: string;
  ending: string;
  /** Punctuation that follows the ending. */
  close: string;
  /** True when the player typed the ending too. */
  doubled: boolean;
}

export const lineText = (l: Line) => `${l.lead}${l.gap}${l.open}${l.ending}${l.close}`;

const count = (s: string, c: string) => s.split(c).length - 1;

/**
 * Splits typed text into the words before the ending, any quote or bracket
 * opening onto it, and the punctuation that belongs after it.
 */
export function splitTail(text: string): { lead: string; open: string; close: string } {
  const m = /[\s.,!?;:"()]*$/.exec(text)!;
  const lead = text.slice(0, m.index);
  let open = '';
  let close = '';
  let quotes = count(lead, '"');
  // A quote opened on an earlier line closes here when it hugs the words or their punctuation.
  if (!quotes && lead && /^(\s*[.,!?;:)]+\s*)?"/.test(m[0])) quotes = 1;
  for (const c of m[0]) {
    if (c === '"') {
      if (quotes++ % 2) close += c;
      else open += c;
    } else if (c === '(') open += c;
    else if (!/\s/.test(c)) close += c;
  }
  return { lead, open, close };
}

const plain = (s: string) => s.toLowerCase();

/** Builds a line from what was typed for it. */
export function compose(raw: string, ending: string): Line {
  let { lead, open, close } = splitTail(cleanText(raw));
  let doubled = false;
  if (!open && plain(lead).endsWith(plain(ending))) {
    const before = lead.slice(0, lead.length - ending.length);
    if (/[\s"(]$|[\p{L}\p{N}]-$/u.test(before)) {
      const inner = splitTail(before);
      if (/[\p{L}\p{N}]/u.test(inner.lead) && !inner.close) {
        lead = inner.lead;
        open = inner.open;
        doubled = true;
      }
    }
  }
  const joined = /[\p{L}\p{N}]-$/u.test(lead) && !open;
  return { lead, gap: joined ? '' : ' ', open, ending, close, doubled };
}

/** What a player would type to get a finished line back, or null if it doesn't end that way. */
export function decompose(line: string, ending: string): string | null {
  const text = cleanText(line);
  const at = text.lastIndexOf(ending);
  if (at < 0) return null;
  const before = text.slice(0, at);
  const after = text.slice(at + ending.length);
  const typed = (after.startsWith('"') ? before.trimEnd() : before) + after;
  return lineText(compose(typed, ending)) === text ? typed.trim() : null;
}

const wordsIn = (s: string) => foldText(s).split(' ').filter(Boolean);

/** Why one line can't be entered, or null. */
export function lineProblem(raw: unknown, ending: string): string | null {
  if (typeof raw !== 'string') return 'Write your line';
  if (raw.length > 200) return `Keep your line to ${LONGEST} characters`;
  if (raw.includes('@')) return 'Leave out handles and addresses';
  const l = compose(raw, ending);
  if (!l.lead) return `Write something before "${ending}"`;
  const why = textProblem(l.lead, LIMITS);
  if (why) return why;
  if (l.close.length > MOST_MARKS || l.open.length > 2) return 'Use less punctuation at the end';
  if ((l.lead.match(/\p{L}/gu) ?? []).length < 2) return 'Write a little more';
  return textProblem(lineText(l), WHOLE);
}

export interface Problem {
  /** The line at fault, or -1 for the whole poem. */
  at: number;
  why: string;
}

export const samePoem = (a: readonly string[], b: readonly string[]) =>
  foldText(a.join(' ')) === foldText(b.join(' '));

/** Why a poem can't be entered, or null. */
export function poemProblem(typed: unknown, endings: readonly string[]): Problem | null {
  if (!Array.isArray(typed) || typed.length !== LINES)
    return { at: -1, why: 'A poem has four lines' };
  const leads: string[] = [];
  for (let i = 0; i < LINES; i++) {
    const why = lineProblem(typed[i], endings[i]);
    if (why) return { at: i, why };
    const lead = foldText(compose(typed[i], endings[i]).lead);
    const twin = leads.indexOf(lead);
    if (twin >= 0) return { at: i, why: `Line ${i + 1} repeats line ${twin + 1}` };
    leads.push(lead);
  }
  if (leads.join(' ').split(' ').length < FEWEST_WORDS)
    return { at: -1, why: `Write at least ${FEWEST_WORDS} words in all` };
  // Words split across two lines are read together too.
  const all = endings.map((e, i) => lineText(compose(typed[i], e)));
  for (let i = 0; i + 1 < LINES; i++) {
    const why = textProblem(`${all[i]} ${all[i + 1]}`, { longest: 200, words: 40, noun: 'poem' });
    if (why) return { at: -1, why };
  }
  return null;
}

// Drafts in the editor

/** A line being written. `mark` is the punctuation set after its ending. */
export type Draft = { text: string; mark: string };

export const MARKS = [',', '.', '?', '!'] as const;

export const typedOf = (d: Draft) => (d.text.trim() ? d.text.trimEnd() + d.mark : '');

/** Settles a line once the player leaves it: trailing punctuation and a repeated ending move out. */
export function settle(d: Draft, ending: string): Draft {
  const l = compose(d.text + d.mark, ending);
  if (!l.lead) return { text: '', mark: '' };
  if (!l.doubled && !splitTail(cleanText(d.text)).close) return d;
  return { text: l.open ? `${l.lead} ${l.open}` : l.lead, mark: l.close };
}

/** Sets or clears the punctuation after an ending, keeping any closing quote. */
export function toggleMark(d: Draft, ending: string, mark: string): Draft {
  const s = settle(d, ending);
  const quotes = s.mark.replace(/[^")]/g, '');
  const now = s.mark.replace(/[")]/g, '');
  return { text: s.text, mark: (now === mark ? '' : mark) + quotes };
}

// Advice while writing

const vowelSound = (w: string) => {
  const s = plain(w);
  if (/^(hour|honest|honou?r|heir)/.test(s)) return true;
  if (/^(uni|use|usu|eu|one|once|ubiq|ufo|uk)/.test(s)) return false;
  return /^[aeiou]/.test(s);
};

const partnerOf = (scheme: string, i: number) =>
  [...scheme].findIndex((c, j) => c === scheme[i] && j !== i);

const TIPS = [
  'Set the scene.',
  'Build on it.',
  'Give the story a turn.',
  'Land the ending with a surprise.',
];

/** A gentle suggestion about one line, or null. */
export function nudge(
  typed: readonly string[],
  endings: readonly string[],
  scheme: string,
  i: number,
): string | null {
  const l = compose(typed[i] ?? '', endings[i]);
  if (!l.lead) return null;
  const words = wordsIn(l.lead);
  const last = words.at(-1) ?? '';
  if (l.doubled) return `"${l.ending}" is already waiting at the end.`;
  const bare = /[\p{L}]$/u.test(l.lead) && !l.open;
  if (bare && last === 'a' && vowelSound(l.ending)) return `Try "an ${l.ending}".`;
  if (bare && last === 'an' && !vowelSound(l.ending)) return `Try "a ${l.ending}".`;
  const left = LONGEST - l.lead.length;
  if (left <= 10)
    return left > 0
      ? `${left} ${left === 1 ? 'character' : 'characters'} left in this line.`
      : 'This line is full.';
  const reused = endings.find((e) => words.includes(plain(e)));
  if (reused) return `You used "${reused}" early. Save it for the end?`;

  const p = partnerOf(scheme, i);
  const other = p >= 0 ? compose(typed[p] ?? '', endings[p]).lead : '';
  if (other.length >= 12 && l.lead.length >= 12) {
    if (l.lead.length > other.length * 1.9)
      return `Line ${i + 1} runs much longer than line ${p + 1}, its rhyme.`;
    if (other.length > l.lead.length * 1.9 && l.close)
      return `Line ${i + 1} is much shorter than line ${p + 1}, its rhyme.`;
  }
  return null;
}

/** The line of guidance under the poem. */
export function advice(
  typed: readonly string[],
  endings: readonly string[],
  scheme: string,
  at: number,
): string {
  const lines = endings.map((e, i) => compose(typed[i] ?? '', e));
  const written = lines.filter((l) => l.lead).length;
  const l = lines[at];
  if (!written) {
    const p = partnerOf(scheme, 0);
    return p >= 0
      ? `"${endings[0]}" rhymes with "${endings[p]}". Fill in the words before each ending.`
      : 'Fill in the words before each ending.';
  }
  const hint = l && nudge(typed, endings, scheme, at);
  if (hint) return hint;
  if (written === LINES) {
    const firsts = lines.map((x) => wordsIn(x.lead)[0]);
    if (firsts.every((w) => w === firsts[0]))
      return 'Every line starts the same way. Try mixing it up.';
    return 'All four lines are in. Give it a read.';
  }
  if (!l) return TIPS[lines.findIndex((x) => !x.lead)];
  const p = partnerOf(scheme, at);
  const pair = p >= 0 ? `"${l.ending}" rhymes with "${endings[p]}". ` : '';
  return pair + TIPS[at];
}

const IDEAS = [
  'Let a household object tell the story.',
  'Write it as an excuse for being late.',
  'Make it a complaint to a very odd neighbor.',
  'Tell it from the point of view of a pet.',
  'Write a tiny mystery about a missing snack.',
  'Turn it into a wildly exaggerated boast.',
  'Describe the worst holiday you can imagine.',
  'Write it as a recipe that goes wrong.',
  'Make it a weather report from another planet.',
  'Write a love poem to your favorite snack.',
  'Start with a rumor spreading through town.',
  'Write the last four lines of an epic quest.',
  'Apologize for something absurd.',
  'Advertise something nobody would buy.',
  'Write about a grandparent with a secret talent.',
  'Capture one quiet moment from this week.',
  'Write the rules of a club no one understands.',
  'Let an animal review a restaurant.',
  'Write line 4 first, then work backward.',
  'Report the news from under the sea.',
];

export const ideaCount = IDEAS.length;
export const idea = (n: number) => IDEAS[((n % IDEAS.length) + IDEAS.length) % IDEAS.length];

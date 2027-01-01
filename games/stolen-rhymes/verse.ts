// What makes a poem fit to enter, and the advice shown while writing.
import {
  countWords,
  type EntryAdvice,
  type EntryProblem,
  endLine,
  foldText,
  type TextLimits,
  textProblem,
} from 'zolvery';

export const LINES = 4;
/** Most characters written before an ending. */
export const LONGEST = 60;
const MOST_WORDS = 14;
/** Fewest words written across the whole poem. */
const FEWEST_WORDS = 10;

export const LIMITS: TextLimits = {
  longest: LONGEST,
  shortest: 2,
  words: MOST_WORDS,
  noun: 'line',
};
const WHOLE: TextLimits = { longest: 120, words: MOST_WORDS + 2, noun: 'line' };

const plain = (s: string) => s.toLowerCase();
const wordsIn = (s: string) => foldText(s).split(' ').filter(Boolean);

/** The finished lines of a poem. */
export const poemOf = (typed: readonly string[], endings: readonly string[]) =>
  endings.map((e, i) => endLine(typed[i], e).text);

/** Why one line can't be entered, or null. The editor makes the same checks on endings. */
export function lineProblem(raw: unknown, ending: string): string | null {
  if (typeof raw !== 'string') return 'Write your line';
  if (raw.length > 240) return `Keep your line to ${LONGEST} characters`;
  const l = endLine(raw, ending);
  if (!l.lead) return `Write something before "${ending}"`;
  if (l.close.length > 4 || l.open.length > 2) return 'Use less punctuation at the end';
  return textProblem(l.lead, LIMITS) ?? textProblem(l.text, WHOLE);
}

export const samePoem = (a: readonly string[], b: readonly string[]) =>
  foldText(a.join(' ')) === foldText(b.join(' '));

/** Why a poem can't be entered, or null. */
export function poemProblem(typed: unknown, endings: readonly string[]): EntryProblem | null {
  if (!Array.isArray(typed) || typed.length !== LINES)
    return { at: -1, why: 'A poem has four lines' };
  const leads: string[] = [];
  let words = 0;
  for (let i = 0; i < LINES; i++) {
    const why = lineProblem(typed[i], endings[i]);
    if (why) return { at: i, why };
    const lead = endLine(typed[i], endings[i]).lead;
    const twin = leads.indexOf(foldText(lead));
    if (twin >= 0) return { at: i, why: `Line ${i + 1} repeats line ${twin + 1}` };
    leads.push(foldText(lead));
    words += countWords(lead);
  }
  if (words < FEWEST_WORDS)
    return { at: -1, why: `Write at least ${FEWEST_WORDS} words in all`, unfinished: true };
  // Words split across two lines are read together too.
  const all = poemOf(typed, endings);
  for (let i = 0; i + 1 < LINES; i++) {
    const why = textProblem(`${all[i]} ${all[i + 1]}`, { longest: 200, words: 40, noun: 'poem' });
    if (why) return { at: -1, why };
  }
  return null;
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
  const l = endLine(typed[i] ?? '', endings[i]);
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
  const other = p >= 0 ? endLine(typed[p] ?? '', endings[p]).lead : '';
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
): string | EntryAdvice {
  const lines = endings.map((e, i) => endLine(typed[i] ?? '', e));
  const written = lines.filter((l) => l.lead).length;
  const l = lines[at];
  if (!written) {
    const p = partnerOf(scheme, 0);
    return p >= 0
      ? `"${endings[0]}" rhymes with "${endings[p]}". Fill in the words before each ending.`
      : 'Fill in the words before each ending.';
  }
  const hint = l && nudge(typed, endings, scheme, at);
  if (hint) return { text: hint, tone: 'hold' };
  if (written === LINES) {
    const firsts = lines.map((x) => wordsIn(x.lead)[0]);
    if (firsts.every((w) => w === firsts[0]))
      return { text: 'Every line starts the same way. Try mixing it up.', tone: 'hold' };
    return { text: 'All four lines are in. Give it a read.', tone: 'good' };
  }
  if (!l) return TIPS[lines.findIndex((x) => !x.lead)];
  const p = partnerOf(scheme, at);
  const pair = p >= 0 ? `"${l.ending}" rhymes with "${endings[p]}". ` : '';
  return pair + TIPS[at];
}

export const IDEAS = [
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

/** The ideas, starting at a different one for each player. */
export const ideasFrom = (n: number) => {
  const k = n % IDEAS.length;
  return [...IDEAS.slice(k), ...IDEAS.slice(0, k)];
};

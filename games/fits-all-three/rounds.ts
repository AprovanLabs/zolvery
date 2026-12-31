// Rounds of Fits All Three. A round is written "moon: moonlight, moonwalk, full moon",
// and a game joins five rounds with ";".

export const ROUNDS = 5;
export const TRIES = 3;

export interface Clue {
  word: string;
  /** Whether the clue comes before the answer. */
  before: boolean;
  /** Whether the pair is written as two words. */
  spaced: boolean;
}

export interface Round {
  answer: string;
  clues: Clue[];
}

const WORD = /^[a-z]{2,12}$/;

export function clueOf(answer: string, phrase: string): Clue | null {
  const parts = phrase.trim().split(/\s+/);
  let clue: Clue | null = null;
  if (parts.length === 2) {
    if (parts[0] === answer) clue = { word: parts[1], before: false, spaced: true };
    else if (parts[1] === answer) clue = { word: parts[0], before: true, spaced: true };
  } else if (parts.length === 1) {
    if (phrase.startsWith(answer) && phrase.length > answer.length + 1)
      clue = { word: phrase.slice(answer.length), before: false, spaced: false };
    else if (phrase.endsWith(answer))
      clue = { word: phrase.slice(0, -answer.length), before: true, spaced: false };
  }
  return clue && WORD.test(clue.word) && clue.word !== answer ? clue : null;
}

export function phraseOf(answer: string, c: Clue): string {
  const gap = c.spaced ? ' ' : '';
  return c.before ? c.word + gap + answer : answer + gap + c.word;
}

export function parseRound(text: string): Round {
  const bad = () => new Error('Write each round like "moon: moonlight, moonwalk, full moon"');
  const [answer = '', list = ''] = text
    .toLowerCase()
    .split(':')
    .map((x) => x.trim());
  if (!/^[a-z]{3,10}$/.test(answer)) throw bad();
  const clues = list.split(',').map((p) => clueOf(answer, p.trim()));
  if (clues.length !== 3 || clues.some((c) => !c)) throw bad();
  if (new Set(clues.map((c) => c!.word)).size !== 3) throw new Error('Use three different clues');
  return { answer, clues: clues as Clue[] };
}

export const writeRound = (r: Round) =>
  `${r.answer}: ${r.clues.map((c) => phraseOf(r.answer, c)).join(', ')}`;

export function parse(text: unknown): Round[] {
  if (typeof text !== 'string' || text.length > 800)
    throw new Error('Write five rounds split by ";"');
  const rounds = text.split(';').map(parseRound);
  if (rounds.length !== ROUNDS) throw new Error(`A game has ${ROUNDS} rounds`);
  return rounds;
}

/** Points for solving a round after `used` misses and hints. */
export const worth = (used: number) => TRIES - used;

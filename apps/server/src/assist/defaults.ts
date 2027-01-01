// What a new game gets without asking the model: a link preview and a listing.
import {
  CATEGORIES,
  CATEGORY_INFO,
  type Category,
  type CheckReport,
  entryOf,
  type GameMeta,
  guessName,
  type SourceFiles,
  sourceProblem,
  TAG_IDS,
  type Tag,
  tagInfo,
  tidyMeta,
} from 'zolvery/platform';

const SUMMARY = 'summary.ts';
const MADE = '// Written by Zolvery from the scores this game shows.\n';

const codeOf = (files: SourceFiles) =>
  Object.entries(files)
    .filter(([p, f]) => typeof f === 'string' && /\.[jt]sx?$/.test(p) && !/\.test\./.test(p))
    .map(([, f]) => f as string)
    .join('\n');

/** The text of the `<Seats ...>` tag, or ''. */
function seatsTag(code: string) {
  const at = code.search(/<Seats[\s/>]/);
  if (at < 0) return '';
  let depth = 0;
  for (let i = at; i < Math.min(code.length, at + 4000); i++) {
    const c = code[i];
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '>' && depth === 0) return code.slice(at, i);
  }
  return '';
}

/** The expression a prop of a tag is given. */
function propOf(tag: string, name: string) {
  const m = new RegExp(`\\s${name}=\\{`).exec(tag);
  if (!m) return '';
  const from = m.index + m[0].length;
  let depth = 1;
  for (let i = from; i < tag.length; i++) {
    if (tag[i] === '{') depth++;
    else if (tag[i] === '}' && --depth === 0) return tag.slice(from, i).trim();
  }
  return '';
}

const PLAIN_FIELD = /^(scores?|points?|totals?|pts)$/i;

/** What the scores count, from the words beside them. */
function unitOf(tag: string, field: string, scores: string) {
  const fit = (s: string | undefined) => {
    const t = s?.trim().toLowerCase();
    return t && /^[a-z][a-z ]{1,15}$/.test(t) ? t : undefined;
  };
  const label = fit(/\slabel=["']([^"']+)["']/.exec(tag)?.[1]);
  if (label && !/^(players?|seats?|scores?|scoreboard|table)$/.test(label)) return label;
  const notes = propOf(tag, 'notes');
  const bare = /\snotes=["']([^"']+)["']/.exec(tag)?.[1];
  const same = /^\[\s*['"]([^'"]+)['"]\s*,\s*['"]\1['"]/.exec(notes)?.[1];
  const each = /=>\s*\(?\s*['"]([^'"]+)['"]\s*\)?$/.exec(notes)?.[1];
  const counted = /:\s*['"]([a-z ]+s(?: [a-z]+)?)['"][\s)]*$/i.exec(notes)?.[1];
  const shown = /`\$\{\w+\}\s+([a-z ]+s(?: [a-z]+)?)`/.exec(`${notes} ${scores}`)?.[1];
  const meter = fit(/<Meter[^>]*\slabel=["']([^"']+)["']/.exec(notes)?.[1]);
  const said = fit(same ?? each ?? bare ?? counted ?? shown);
  if (said) return said;
  if (meter && !/^(scores?|points?|progress)$/.test(meter)) return meter;
  return PLAIN_FIELD.test(field) ? 'points' : undefined;
}

/** A `summary.ts` that shows the scores the game's view gives `<Seats>`, or null. */
export function autoSummary(files: SourceFiles): string | null {
  const entry = entryOf(files);
  const code = entry && typeof files[entry] === 'string' ? (files[entry] as string) : '';
  if (/\brealtime\s*:/.test(codeOf(files))) return null;
  const view = /export\s+default\s+function\s*\w*\s*\(\s*\{([^}]*)\}/.exec(code)?.[1];
  if (!view) return null;
  const state = /(?:^|,)\s*state\s*(?::\s*(\w+))?\s*(?:,|$)/.exec(view.trim());
  if (!state) return null;
  const v = state[1] ?? 'state';
  const tag = seatsTag(code);
  const scores = propOf(tag, 'scores');
  const field =
    new RegExp(`^${v}\\.(\\w+)$`).exec(scores)?.[1] ??
    new RegExp(
      `^${v}\\.(\\w+)\\.map\\(\\s*\\(?(\\w+)\\)?\\s*=>\\s*(?:\\2|\`\\$\\{\\2\\}[^\`]*\`|[^\`]*\\?\\s*['"][^'"]*['"]\\s*:\\s*\`\\$\\{\\2\\}[^\`$]*\`)\\s*\\)$`,
    ).exec(scores)?.[1] ??
    new RegExp(`^\\[\\s*(?:\`\\$\\{)?${v}\\.(\\w+)\\[0\\]`).exec(scores)?.[1];
  if (!field) return null;
  const unit = unitOf(tag, field, scores);
  return `${MADE}import { defineSummary } from 'zolvery';

export default defineSummary((view: any, { seats }) => {
  const scores = view?.${field};
  if (!Array.isArray(scores) || scores.length !== seats) return null;
  if (!scores.every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  return { scores${unit ? `, unit: '${unit}'` : ''} };
});
`;
}

const isAuto = (files: SourceFiles) => {
  const f = files[SUMMARY];
  return typeof f === 'string' && f.startsWith(MADE);
};

/** The files without a summary Zolvery wrote, which the model needn't read. */
export function withoutAuto(files: SourceFiles): SourceFiles {
  if (!isAuto(files)) return files;
  const { [SUMMARY]: _, ...rest } = files;
  return rest;
}

/**
 * Gives a new game a summary, and keeps one Zolvery wrote in step with the
 * game. A summary the game already had of its own stays.
 */
export function withAuto(files: SourceFiles, before: SourceFiles, fresh: boolean): SourceFiles {
  if (!fresh && !isAuto(before)) return files;
  if (Object.keys(files).some((p) => /^summary\.[jt]s$/.test(p))) return files;
  const made = autoSummary(files);
  const next = made ? { ...files, [SUMMARY]: made } : files;
  return sourceProblem(next) ? files : next;
}

const EXTRAS: [file: RegExp, blamed: RegExp, name: string][] = [
  [/^mini\.[jt]s$/, /\bmini\.[jt]s\b|mini (view|mode)/i, 'mini mode'],
  [/^summary\.[jt]s$/, /\bsummary\.[jt]s\b/, 'the custom link preview'],
];

/**
 * A new game's files without the optional extras a failed check blames, so
 * that the game itself survives. Null when no extra is to blame.
 */
export function withoutExtras(
  files: SourceFiles,
  report: CheckReport,
): { files: SourceFiles; left: string[] } | null {
  const said = [
    ...report.problems.map((p) => `${p.file ?? ''} ${p.message}`),
    ...report.checks.filter((c) => c.status === 'fail').map((c) => `${c.title} ${c.detail ?? ''}`),
  ].join('\n');
  const next = { ...files };
  const left: string[] = [];
  for (const [file, blamed, name] of EXTRAS) {
    const found = Object.keys(files).filter((p) => file.test(p));
    if (!found.length || !blamed.test(said)) continue;
    for (const p of found) delete next[p];
    left.push(name);
  }
  return left.length ? { files: next, left } : null;
}

// ---- Listing

const IMPORT = /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*['"]zolvery['"]/g;

const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const phrase = (list: string) => new RegExp(`\\b(?:${list})`, 'gi');
const whole = (list: readonly string[]) => list.map((w) => `${literal(w)}s?\\b`);

/** Words that point to a category. */
const HINTS: Record<Category, RegExp> = {
  word: phrase(
    'words?\\b|letters?\\b|spell|anagram|crossword|cryptogram|cipher|vocab|alphabet|pangram',
  ),
  logic: phrase('puzzles?\\b|logic|sudoku|solve|solution|clues?\\b|riddle|maze'),
  cards: phrase('cards?\\b|decks?\\b|suits?\\b|tricks?\\b|discard|hand\\b|poker|solitaire'),
  board: phrase('board game|pieces?\\b|opponent|in a row|capture|territor|squares?\\b'),
  dice: phrase('dice\\b|die\\b|roll(?:s|ed|ing)?\\b'),
  party: phrase(
    'party|traitor|sabot|impost|hidden role|secret role|charades|bluff|vot(?:e|es|ing)\\b|group',
  ),
  sports: phrase(
    'arcade|real.?time|dodg|reflex|aim\\b|shoot|golf|soccer|football|basketball|tennis|bowl|hockey|ball\\b|high score',
  ),
  trivia: phrase('trivia|quiz|questions?\\b|knowledge|facts?\\b|geograph'),
};

const ALSO = Object.fromEntries(
  (Object.keys(CATEGORIES) as Category[]).map((c) => [
    c,
    phrase(whole(CATEGORY_INFO[c].also).join('|')),
  ]),
) as Record<Category, RegExp>;

/** Kit names that point to a category, and how strongly. */
const KIT: [RegExp, Category, number][] = [
  [
    /^(Hand|Card|CardTable|TableBar|Trick|deck|deal|followSuit|PlayingCard|rankOf|suitOf|useTrick)$/,
    'cards',
    3,
  ],
  [/^(Die|Dice|DiceTray|useRoll|rollDice)$/, 'dice', 3],
  [
    /^(sharedWords|wordList|tieredWords|useSpelling|spell|LetterRack|findPlays|crossword)$/,
    'word',
    3,
  ],
  [
    /^(sheetPuzzle|stepPuzzle|useSheet|useSteps|solutions|generateMaze|FASTEST_SOLVE|solved)$/,
    'logic',
    3,
  ],
  [/^(hiddenRoles|Roster|Council|castVote|partyGame|PartyView|submitEntry)$/, 'party', 4],
  [/^(useRealtime|Playfield|ShotTable|useShots|arena|teamSport)$/, 'sports', 4],
  [/^(RegionMap|distanceKm)$/, 'trivia', 2],
  [/^(useMove|Token|hexGrid|territoryMap|EdgeBoard|search)$/, 'board', 1],
];

/** More words for tags than players search by. */
const MORE: Partial<Record<Tag, string>> = {
  'in-a-row':
    '(?:three|four|five|six|[3-6]) in a row|line up|connect (?:four|4)|tic.tac.toe|gomoku',
  capture: 'captur|take (?:your |the )?opponent|jump over',
  territory: 'claim|territor|control (?:the )?most|surround',
  race: 'finish line|reach the (?:other|far|finish|end|goal)|first to (?:reach|cross|get)|race to',
  'hidden-pieces': 'hidden (?:ships?|fleet|pieces?|mines?)|battleship|secretly place',
  shedding:
    'empty (?:your|their) hand|get rid of|first (?:player )?(?:to )?(?:play|empty|shed)|crazy eights',
  'trick-taking': 'tricks?\\b|follow suit',
  'sets-and-runs': 'sets? of (?:three|3)|runs? of|melds?',
  'push-your-luck': 'push your luck|bank|bust|risk',
  'word-guessing':
    'guess (?:the|a) (?:hidden |secret )?word|hidden word|secret word|hangman|wordle',
  'word-building':
    '(?:make|build|form|find|spell) (?:as many )?words|from (?:the|these|seven|\\w+) letters|anagram',
  'word-links': 'connect(?:ed|ion)? (?:between )?words|related words|belong together',
  numbers: 'sums?\\b|add up|adds? up|arithmetic|math|equals?\\b|target (?:number|total|sum)',
  paths: 'paths?\\b|routes?\\b|mazes?\\b|connect',
  matching:
    'matching pairs|find (?:the |all )?(?:matching )?pairs|match(?:ing)? (?:three|3|pairs|tiles)|memory game',
  'grid-logic': 'each row|every row|sudoku|fill (?:in )?(?:the|each|every)',
  planning: 'fewest moves|as few moves|plan ahead|push',
  deduction: 'deduc|work out|figure out who|clues',
  arcade: 'dodg|reflex|arcade|high score|falling|real.?time',
  aiming: 'aim\\b|shoot|launch|flick|sling|putt',
  'ball-sports': 'soccer|football|basketball|tennis|hockey|volleyball|bowling|golf',
  geography: 'countr|capitals?\\b|flags?\\b|geograph|cities',
  estimation: 'estimat|closest guess|guess how',
  'general-knowledge': 'trivia|quiz|questions',
  'clue-giving': 'charades|give (?:a |one )?clue|describe|act out',
  relaxing: 'cozy|cosy|relax|calm|gentle|chill',
  strategy: 'strateg|outwit|outsmart',
  classic: 'classic|traditional',
};

/** Search words too loose to tag a game by. */
const LOOSE = new Set([
  'risk',
  'map',
  'team',
  'route',
  'acting',
  'action',
  'retro',
  'casual',
  'thinking',
  'history',
  'facts',
  'drawing',
  'writing',
  'pairs',
  'draft',
  'aim',
  'race',
  'mystery',
  'abstract',
  'how many',
  'climbing',
  'lying',
  'tactics',
  'connecting',
  'partners',
  'physics',
]);

const TAG_WORDS = TAG_IDS.map((id) => {
  const info = tagInfo(id);
  const words = [info.name.toLowerCase(), ...(info.also ?? [])].filter((w) => !LOOSE.has(w));
  const more = MORE[id];
  return [id, [phrase(whole(words).join('|')), ...(more ? [phrase(more)] : [])]] as const;
});

const hits = (re: RegExp, text: string) => Math.min(4, text.match(re)?.length ?? 0);

/** A first guess at how players would find a game, from its code and words. */
export function guessMeta(files: SourceFiles, idea = ''): GameMeta {
  const code = codeOf(files);
  const used = new Set([...code.matchAll(IMPORT)].flatMap((m) => m[1].match(/\w+/g) ?? []));
  const rules = typeof files['rules.md'] === 'string' ? files['rules.md'].slice(0, 3000) : '';
  const about = /\bdescription:\s*(['"`])((?:\\.|(?!\1)[^\\\n]){1,300})\1/.exec(code)?.[2] ?? '';
  const lead = `${guessName(files) ?? ''}. ${about}. ${idea.slice(0, 600)}`;
  const weight = (re: RegExp) => hits(re, lead) * 2 + hits(re, rules);

  const seats = /\bseats:\s*(\[[^\]]*\]|\d+)/.exec(code)?.[1];
  const many = (seats?.match(/\d+/g) ?? []).some((n) => Number(n) > 1);
  const live = /\brealtime\s*:/.test(code);
  const group = /\bgroup:\s*[{A-Za-z]/.test(code) || used.has('partyGame');
  const coop = /\bcoop:\s*true/.test(code);
  const teams = /\bteams:\s*[\d[]/.test(code);

  const score = Object.fromEntries(Object.keys(CATEGORIES).map((c) => [c, 0])) as Record<
    Category,
    number
  >;
  for (const c of Object.keys(CATEGORIES) as Category[])
    score[c] += weight(HINTS[c]) + weight(ALSO[c]);
  for (const [re, c, n] of KIT) {
    const k = [...used].filter((u) => re.test(u)).length;
    if (k) score[c] += n * Math.min(3, k);
  }
  if (hits(HINTS.word, lead) >= 1) score.word += 5;
  if (live) score.sports += 8;
  if (group) score.party += 10;
  if (!many) score.logic += 2;
  else score.board += 2;

  const tagged = TAG_WORDS.filter(([id]) => tagInfo(id).home)
    .map(([id, all]) => [id, all.reduce((n, re) => n + weight(re), 0)] as [Tag, number])
    .filter(([, n]) => n >= 2);
  for (const [id, n] of tagged) score[tagInfo(id).home!] += Math.min(4, n) / 2;

  const [category, top] = (Object.entries(score) as [Category, number][]).sort(
    (a, b) => b[1] - a[1],
  )[0];
  if (top < 4) return {};

  const sure: Tag[] = [];
  if (group && category === 'party') sure.push('in-person');
  if (used.has('hiddenRoles')) sure.push('social-deduction');
  if (live && category === 'sports' && !tagged.some(([id]) => tagInfo(id).home === 'sports'))
    sure.push('arcade');
  if (category === 'cards' && !many && /solitaire|patience/i.test(`${lead} ${rules}`))
    sure.push('solitaire');
  if (used.has('sheetPuzzle') && category === 'logic' && !tagged.length) sure.push('grid-logic');
  const ranked = tagged
    .filter(([id]) => !['in-person', 'cooperative', 'teams', 'solitaire'].includes(id))
    .map(([id, n]) => [id, tagInfo(id).home === category ? n + 3 : n - 3] as [Tag, number])
    .filter(([, n]) => n >= 3)
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);
  const tags = [...new Set([...sure, ...ranked])].slice(0, 2);
  if (coop) tags.push('cooperative');
  else if (teams) tags.push('teams');

  const styles = TAG_WORDS.filter(([id]) => !tagInfo(id).home && id !== 'original')
    .filter(([, all]) => all.some((re) => hits(re, lead) > 0))
    .map(([id]) => id)
    .slice(0, 1);

  const daily = /\bdaily:\s*\{/.test(code);
  const length = !many || live || daily || category === 'dice' ? 'quick' : 'medium';
  return tidyMeta({ category, tags: [...tags, ...styles], length });
}

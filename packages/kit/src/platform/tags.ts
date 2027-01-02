// The curated list of tags. Each entry feeds browsing, search, and the maker's picker.

export const CATEGORIES = {
  word: 'Word',
  logic: 'Logic',
  cards: 'Cards',
  board: 'Board',
  dice: 'Dice',
  party: 'Party',
  sports: 'Sports',
  trivia: 'Trivia',
} as const;
export type Category = keyof typeof CATEGORIES;

/**
 * One sentence on each category, other words players search for, and the
 * built-in game whose icon stands for it.
 */
export const CATEGORY_INFO: Record<
  Category,
  { about: string; also: readonly string[]; face: string }
> = {
  word: {
    face: 'anagrams',
    about: 'Guess, build, and connect words.',
    also: ['letters', 'vocabulary'],
  },
  logic: {
    face: 'star-battle',
    about: 'Puzzles with one right answer.',
    also: ['puzzle', 'brain teaser'],
  },
  cards: { face: 'hearts', about: 'Card games for one player or a full table.', also: ['deck'] },
  board: { face: 'chess', about: 'Board games old and new.', also: ['tabletop'] },
  dice: { face: 'liars-dice', about: 'Roll the dice and make the most of them.', also: ['die'] },
  party: { face: 'mafia', about: 'Lively games for a group.', also: ['group', 'social'] },
  sports: {
    face: 'basketball',
    about: 'Games of skill, aim, and quick hands.',
    also: ['skill', 'physics'],
  },
  trivia: {
    face: 'name-the-flag',
    about: 'Test what you know.',
    also: ['quiz', 'knowledge', 'facts'],
  },
};

export interface TagInfo {
  name: string;
  /** One sentence on what these games have in common. */
  about: string;
  /** Where the tag is usually found. Any game may carry it. Absent for broad tags. */
  home?: Category;
  /** Other words players search for. */
  also?: readonly string[];
}

const t = (home: Category | undefined, name: string, about: string, ...also: string[]) =>
  ({ name, about, ...(home ? { home } : {}), ...(also.length ? { also } : {}) }) as TagInfo;

/**
 * Tags with a `home` say how a game plays. The rest are broad and describe its
 * style. Ids are stored, so keep old ones valid.
 */
export const TAG_INFO = {
  // Party and social
  'social-deduction': t(
    'party',
    'Social deduction',
    'Someone at the table is lying. Work out who.',
    'hidden role',
    'secret role',
    'hidden traitor',
    'traitor',
    'sabotage',
    'saboteur',
  ),
  'in-person': t(
    'party',
    'In person',
    'Games for a group in the same room, sharing one screen.',
    'same room',
    'one phone',
    'one device',
    'face to face',
    'game night',
  ),
  'clue-giving': t(
    'party',
    'Clue giving',
    'Give clues with words, gestures, or drawings while others guess.',
    'charades',
    'guessing game',
    'act it out',
    'acting',
    'drawing game',
  ),
  bluffing: t(
    'party',
    'Bluffing',
    'Make claims you can’t back up, and call out anyone who does.',
    'bluff',
    'lying',
    'deception',
  ),
  cooperative: t(
    'party',
    'Cooperative',
    'Everyone plays on the same side and wins or loses together.',
    'co-op',
    'coop',
    'teamwork',
  ),
  teams: t(
    'party',
    'Teams',
    'Play with a partner or on a team against the other side.',
    'team',
    'partnership',
    'partners',
  ),

  // Cards
  'trick-taking': t(
    'cards',
    'Trick-taking',
    'Everyone plays a card, and the best one takes the trick.',
    'tricks',
    'trump',
    'whist',
  ),
  solitaire: t(
    'cards',
    'Solitaire',
    'Sort, stack, and clear a deal on your own.',
    'patience',
    'solo cards',
  ),
  'sets-and-runs': t(
    'cards',
    'Sets and runs',
    'Draw and discard to build sets of a kind and runs in order.',
    'rummy',
    'melds',
    'melding',
  ),
  shedding: t(
    'cards',
    'Shedding',
    'Be the first to play every card in your hand.',
    'climbing',
    'empty your hand',
  ),
  drafting: t(
    'cards',
    'Drafting',
    'Choose from a shared pool and build up a collection.',
    'draft',
    'pick and pass',
    'set collection',
    'deck building',
    'deckbuilder',
  ),
  'push-your-luck': t(
    'cards',
    'Push your luck',
    'Bank what you have, or risk it for more.',
    'press your luck',
    'risk',
  ),

  // Board
  capture: t(
    'board',
    'Capture',
    'Take your opponent’s pieces off the board.',
    'abstract strategy',
    'abstract',
  ),
  territory: t(
    'board',
    'Territory',
    'Spread out and claim more of the board than anyone else.',
    'area control',
    'area majority',
    'conquest',
  ),
  'in-a-row': t(
    'board',
    'In a row',
    'Line up your pieces before your opponent lines up theirs.',
    'alignment',
    'n in a row',
  ),
  race: t('board', 'Racing', 'Get to the finish first.', 'race', 'roll and move'),
  'hidden-pieces': t(
    'board',
    'Hidden pieces',
    'Hunt for pieces your opponent keeps out of sight.',
    'hidden information',
    'fog of war',
    'hidden movement',
  ),

  // Logic
  'grid-logic': t(
    'logic',
    'Grid logic',
    'Fill a grid by following a few simple rules.',
    'logic grid',
    'fill in',
    'pencil puzzle',
    'paper puzzle',
  ),
  numbers: t(
    'logic',
    'Numbers',
    'Add, combine, and balance numbers.',
    'math',
    'maths',
    'arithmetic',
    'sums',
  ),
  paths: t(
    'logic',
    'Paths',
    'Draw routes, connect points, and find the way through.',
    'route',
    'connecting',
    'pathfinding',
  ),
  deduction: t(
    'logic',
    'Deduction',
    'Weigh the clues and work out the one answer that fits.',
    'mystery',
    'detective',
    'whodunit',
    'logic riddle',
  ),
  planning: t(
    'logic',
    'Planning',
    'Think a few moves ahead to make the most of each one.',
    'tactics',
    'optimization',
    'brain teaser',
  ),
  matching: t('logic', 'Matching', 'Find pairs and clear them away.', 'pairs', 'tile matching'),
  'block-pusher': t(
    'logic',
    'Block pusher',
    'Walk around a board and push blocks into place.',
    'block pushing',
    'box pushing',
    'crate puzzle',
    'pushing puzzle',
    'warehouse puzzle',
  ),

  // Word
  'word-guessing': t(
    'word',
    'Guess the word',
    'Uncover a hidden word or phrase, one guess at a time.',
    'word guessing',
    'secret word',
    'hidden word',
  ),
  'word-building': t(
    'word',
    'Build words',
    'Make words from the letters you’re given.',
    'word building',
    'anagram',
    'spelling',
    'word hunt',
    'vocabulary',
  ),
  crosswords: t(
    'word',
    'Crosswords',
    'Fit words into a grid where they cross.',
    'crossword',
    'criss cross',
  ),
  'word-links': t(
    'word',
    'Word links',
    'Find the words that belong together.',
    'word association',
    'compound words',
    'synonyms',
  ),
  codebreaking: t(
    'word',
    'Codebreaking',
    'Crack a hidden code.',
    'code breaking',
    'code breaker',
    'cipher',
    'decode',
  ),
  creative: t(
    'word',
    'Creative',
    'Write, draw, or make something of your own.',
    'writing',
    'drawing',
    'poetry',
  ),

  // Trivia
  geography: t('trivia', 'Geography', 'Countries, cities, flags, and maps.', 'map', 'countries'),
  estimation: t(
    'trivia',
    'Estimation',
    'Guess a number or a size. Closer is better.',
    'estimate',
    'guesstimate',
    'how many',
  ),
  'general-knowledge': t(
    'trivia',
    'General knowledge',
    'Questions from across history, science, and everyday life.',
    'facts',
    'history',
  ),

  // Sports
  'ball-sports': t(
    'sports',
    'Ball sports',
    'Score goals, baskets, and points on the field or court.',
    'athletics',
  ),
  aiming: t(
    'sports',
    'Aim and shoot',
    'Line up your shot and judge the power.',
    'aiming',
    'aim',
    'shooting',
    'physics',
  ),
  arcade: t(
    'sports',
    'Arcade',
    'Fast reflexes and high scores.',
    'action',
    'reflexes',
    'high score',
    'retro',
  ),

  // Broad
  classic: t(undefined, 'Classic', 'Games people have loved for generations.', 'traditional'),
  historical: t(
    undefined,
    'Historical',
    'Games with roots centuries in the past.',
    'ancient',
    'traditional',
  ),
  original: t(undefined, 'Original', 'New games invented by their makers.'),
  strategy: t(undefined, 'Strategy', 'Games where careful choices win.', 'strategic', 'thinking'),
  relaxing: t(
    undefined,
    'Relaxing',
    'Calm games to play at your own pace.',
    'calm',
    'chill',
    'cozy',
    'casual',
    'zen',
  ),
} satisfies Record<string, TagInfo>;

export type Tag = keyof typeof TAG_INFO;

export const TAG_IDS = Object.keys(TAG_INFO) as Tag[];
export const TAGS = Object.fromEntries(TAG_IDS.map((id) => [id, TAG_INFO[id].name])) as Record<
  Tag,
  string
>;
export const tagInfo = (id: Tag): TagInfo => TAG_INFO[id];
/** Whether a tag describes a game's style rather than how it plays. */
export const isBroad = (id: Tag) => !tagInfo(id).home;

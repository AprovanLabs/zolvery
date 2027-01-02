// Parts of the kit only some games need. AI help reads the parts a request touches.

export interface Topic {
  id: string;
  /** The `###` heading of its recipe in guide.md, and the name shown to the model. */
  title: string;
  /** Kit modules, single declarations as `module:Name`, or members as `Type.member`. */
  parts: string[];
  /** Words in a request that call for it. */
  words: RegExp;
  /** A hand-written API reference in this folder, for parts too large to list whole. */
  reference?: string;
  /** Other topics it builds on. */
  with?: string[];
}

const w = (list: string) => new RegExp(`\\b(?:${list})`, 'i');

export const TOPICS: Topic[] = [
  {
    id: 'cards',
    title: 'Card games',
    parts: [
      'play/cards',
      'play/tricks',
      'play/sets',
      'play/sums',
      'play/drawturns',
      'play/bidding',
      'ui/cards',
      'ui/bidding',
      'ui/recap',
      'play/bouts',
      'ui/bouts',
      'ui/face',
      'ui/field',
      'ui/piles',
      'ui/turns',
      'ui/pace',
      'ui/sounds:TableSound',
    ],
    words: w(
      'cards?\\b|decks?\\b|suits?\\b|tricks?\\b|trick-taking|poker|blackjack|twenty-one|solitaire|patience|rummy|gin\\b|cribbage|durak|euchre|spades|hearts|whist|bridge\\b|canasta|pinochle|uno\\b|crazy eights|go fish|old maid|baccarat|melds?\\b|discard|aces?\\b|jokers?\\b|trump|bid|auction|cassino|casino|skat|tarot|hanafuda|hand of|hands? of|deal(s|t|ing|er)?\\b|shuffle|war\\b|slapjack|president|scopa|skat|durak|kings in the corner|memory game|concentration|pairs of',
    ),
  },
  {
    id: 'tiles',
    title: 'Dominoes and tiles',
    parts: ['play/dominoes', 'play/mahjong', 'play/shapes', 'ui/dominoes', 'ui/mahjong'],
    words: w(
      'domino|mah-?jong|rummikub|mexican train|all fives|tile (game|matching|laying)|matching tiles|custom cards|own cards',
    ),
    with: ['cards'],
  },
  {
    id: 'effects',
    title: 'Abilities and card effects',
    parts: ['play/effects'],
    words: w('abilit|card (effect|power)|superpowers?|special powers?|cast(ing)? spells?|mana\\b'),
  },
  {
    id: 'battle',
    title: 'Card battles and deck building',
    parts: [
      'play/decklist',
      'play/lanes',
      'play/search:planTurn',
      'play/search:PlanOptions',
      'play/search:TurnPlanResult',
      'ui/battle',
    ],
    words: w(
      'tcg\\b|ccg\\b|(trading|collectible|collectable|battle|battling|duel(l)?ing|fantasy|strategy) card|card (battl|duel|fighter)|battler|auto.?battl|deck.?build|build(ing)? (a |an |your |their |my )?(own )?decks?|custom decks?|lanes?\\b|summon|creatures?\\b|minions?\\b|factions?\\b',
    ),
    with: ['cards', 'effects'],
  },
  {
    id: 'dice',
    title: 'Dice games',
    parts: [
      'play/dice',
      'play/rerolls',
      'ui/dice',
      'ui/rerolls',
      'ui/base:Die',
      'ui/autoplay:useRoll',
      'ui/autoplay:RollOptions',
    ],
    words: w(
      'dice|die\\b|roll(s|ed|ing|er)?\\b|yahtzee|yatzy|yacht|farkle|craps|backgammon|ludo|parcheesi|pachisi|snakes and ladders|chutes|race (game|to the)|racing|push.your.luck|doubles|bunco|shut the box|royal game of ur|d6|d20|pig\\b|gambl|bet(s|ting)?\\b|wager|risk it|board game for (2|two|3|three|4|four) to',
    ),
  },
  {
    id: 'races',
    title: 'Race games',
    parts: ['play/course', 'play/courserace', 'ui/course'],
    words: w(
      'ludo|parch(ee|i)si|pachisi|chaupar|aggravation|sorry!|uckers|yut|senet|royal game of ur|race (game|to the|home|around)|racing (game|board)|roll.and.move|cowrie|throwing sticks|cross.and.circle|home (lane|stretch|column)|safe squares?',
    ),
    with: ['dice'],
  },
  {
    id: 'boards',
    title: 'Hexagons, lines, jumps, and stacks',
    parts: ['play/hex', 'play/lines', 'play/edges', 'play/jumps', 'ui/edges', 'ui/tower'],
    words: w(
      'hex|honeycomb|hives?\\b|chinese checkers|checkers|draughts|jump|leap|hop(s|ping|ped)?\\b|peg|solitaire|morris|mill\\b|gomoku|alquerque|intersection|lattice|where (the )?lines|dots and boxes|dots-and-boxes|mazes?\\b|loops?\\b|walls?\\b|fences?\\b|edges?\\b|stack|piles? of|towers?\\b|hanoi|abalone|halma|konane|fanorona|nine men|connect(ing)? (the )?(dots|points)|pipes?\\b|network|graph\\b|nodes?\\b',
    ),
  },
  {
    id: 'terrain',
    title: 'Generated terrain',
    parts: ['play/terrain', 'play/fog'],
    words: w(
      'terrain|biomes?\\b|archipelago|continents?\\b|landmass|perlin|height ?map|(random|generated|procedural) (world|island|map)|world generat|map generat|polytopia|civili[sz]ation|4x\\b|empires?\\b|wargame|advance wars|colon(y|ies|i[sz])|settlers|overworld|fair start|fog of war|exploration',
    ),
  },
  {
    id: 'landforms',
    title: 'Landforms on small boards',
    parts: ['play/landforms', 'play/divide', 'play/placenames'],
    words: w(
      'terrain|landforms?\\b|ridges?\\b|obstacles?\\b|choke[ -]?points?|peninsulas?\\b|coastlines?\\b|reefs?\\b|islets?\\b|(random|generated|procedural|mirrored|symmetric(al)?) (lakes?|rocks?|hills?|ponds?|walls?|obstacles?|islands?|maps?|boards?|layouts?)|(lakes?|ponds?|rocks?|hills?|crags?) (in|on|across|around) the (middle|board|map|grid)|place names|town names|(generated|random|invented) (town|village)|stratego|capture the flag|wargame',
    ),
    with: ['layouts'],
  },
  {
    id: 'chess',
    title: 'Chess games and puzzles',
    parts: ['play/chess', 'play/chessart', 'ui/chess'],
    words: w('chess\\b|checkmat|stalemat|mate in (one|two|three|[123])'),
  },
  {
    id: 'blocks',
    title: 'Blocks that cover several cells',
    parts: ['play/blocks', 'ui/blocks'],
    words: w(
      'rush hour|unblock|klotski|huarong|sliding (block|piece|puzzle)|slide (the )?(long )?blocks|block puzzle|parking (jam|lot puzzle)|traffic jam|unblock me|polyomino|pentomino|tetromino|tetris|tangram|katamino|jigsaw|packing puzzle|(fit|fitting|pack|packing) (the |all |every )?(pieces|shapes|blocks)|multi-?cell|domino(es)? (puzzle|with sums)',
    ),
    with: ['logic'],
  },
  {
    id: 'logic',
    title: 'Logic puzzles',
    parts: [
      'play/sheet',
      'play/stored',
      'play/celloutline',
      'ui/sheet',
      'ui/steer',
      'GridProps.onSteer',
    ],
    words: w(
      'logic|sudoku|kakuro|kenken|calcudoku|nonogram|picross|star battle|queens|binary puzzle|takuzu|binairo|futoshiki|skyscraper|slitherlink|nurikabe|fill(s|ing)? (in|each|every|the)|one solution|unique solution|single solution|difficulty|difficulties|levels? of|deduc(e|tion) puzzle|grid puzzle|number puzzle|paths?\\b|route',
    ),
  },
  {
    id: 'pushing',
    title: 'Block pushing puzzles',
    parts: ['play/push', 'ui/push', 'play/explore'],
    words: w(
      'sokoban|push(es|ing)? (a |the |some )?(blocks?|box(es)?|crates?|boulders?|rocks?|barrels?|mirrors?)|(block|box|crate)[ -]push|pushing (puzzle|game)|warehouse|crates?\\b|shortest (path|solution|way)|beam search|procedural(ly generated)? puzzles?|puzzle generat',
    ),
    with: ['logic'],
  },
  {
    id: 'words',
    title: 'Word games',
    parts: ['play/sharedwords', 'play/words', 'play/tiles', 'ui/words'],
    words: w(
      'words?\\b|letters?\\b|spell|anagram|wordle|scrabble|boggle|crossword|hangman|vocab|alphabet|rhym|lexic|phrase|pangram|quordle|spelling bee|guess the|guess(ing)? (a|the) (hidden|secret)|sentence|typing|word search|wordsearch|dictionary|cipher|cryptogram|riddle|trivia|quiz',
    ),
  },
  {
    id: 'crossword',
    title: 'Crossword tile games',
    parts: ['play/bag', 'play/crossword', 'ui/crossword'],
    words: w(
      'scrabble|words with friends|bananagrams|crossplay|lexulous|upwords|(letter|word|alphabet) tiles?|tiles? (with|of) letters|bag of letters|letter bag|(build|building|grow|growing|make|making) (a |one |their own |your own |shared )*crosswords?|crossword (board|tile|race|duel|battle)|crossing words|interlocking words',
    ),
    with: ['words'],
  },
  {
    id: 'aim',
    title: 'Aiming games',
    parts: ['play/physics', 'ui/aim', 'ui/throwing', 'ui/replay'],
    with: ['sounds'],
    words: w(
      'aim|shoot|shot|pool\\b|billiard|snooker|golf|putt|curl(ing)?\\b|shuffleboard|carrom|crokinole|bocce|bowl(ing|s)?\\b|pucks?\\b|balls?\\b|marbles?\\b|physics|collid|collision|bounce|sling|flick|launch|catapult|darts?\\b|cornhole|throw(ing)? game|archery|replay',
    ),
  },
  {
    id: 'slopes',
    title: 'Slopes and terrain for rolling',
    parts: ['play/slopes', 'play/rollterrain', 'ui/slopes'],
    words: w(
      'mini.?golf|putt|croquet|bocce|lawn bowls|pétanque|petanque|(slop(e|es|ed|ing)|hilly|uneven|undulating|tilted) (ground|green|greens|course|courses|lawn|table|fairway)|(slopes?|hills?|ramps?|banks?) (that )?(bend|curve|deflect|push)|(bend|curve)s? (a |the )?(rolling )?(balls?|shots?)|bank(ing)? (balls?|shots?)',
    ),
    with: ['aim'],
  },
  {
    id: 'roles',
    title: 'Hidden-role games',
    parts: ['play/roles', 'ui/council'],
    words: w(
      'social deduction|deduction game|hidden (role|team|identity|traitor|side|allegiance|loyalt)|secret (role|team|identity|identities|agent|side|allegiance|loyalt)|secretly|roles?\\b|traitor|sabot|spy\\b|spies|impost|werewol|mafia|avalon|resistance|werewolf|bluff|deceiv|decepti|accus|vot(e|es|ing)|ballot|liar|lying|murder|villag|among us|undercover|infiltrat|coup\\b|changeling|mole\\b|assassin|secretly|one (of the players|player) is|party game|who is the|whodunit|detective|suspect|negotiat|diplomacy|hidden (goal|agenda|objective)',
    ),
  },
  {
    id: 'party',
    title: 'In-person party games',
    parts: [
      'api:Scoring',
      'api:Group',
      'api:GroupPlayer',
      'api:GroupChoice',
      'api:GroupChange',
      'api:GroupDef',
      'TestOptions.group',
      'TestMatch.group',
      'TestMatch.regroup',
      'play/party',
      'ui/party',
      'ui/partyview',
      'view/tilt:useAwake',
    ],
    words: w(
      'party|charades?|heads.?up|forehead|act(ing)? (it |them )?out|mim(e|ing)\\b|pictionary|catch.?phrase|taboo|wavelength|fishbowl|in.person|same room|pass(ing)? (the|a|one|your) (phone|device)|one (phone|device|shared)|shared (phone|device)|guess(ing)? (what|who)|give clues|clue.giv|describ(e|ing)|drawing game|draw(ing)? and guess|countdown|against the clock|icebreaker|group game|who am i|twenty questions|20 questions',
    ),
  },
  {
    id: 'submissions',
    title: 'Answers written together',
    parts: [
      'play/submissions',
      'ui/submissions',
      'ui/writing',
      'api:CarryOn',
      'GameDef.carryOn',
      'TestMatch.carryOn',
    ],
    words: w(
      'simultaneous|at the same time|all at once|everyone (writes|submits|answers|types|guesses)|each player (writes|submits|answers|types)|writ(e|es|ing|ten) (down )?(a |an |one |their |your )?(word|clue|answer)|typed|type (a|an|in|their|your)|clues?\\b|just one|scattergories|categories game|herd mentality|mind meld|telephone game|telestrations|duplicate|same (word|answer)|match(ing)? (clue|answer|word)|free.?text|party game|co-?op(erative)?\\b|win together',
    ),
  },
  {
    id: 'realtime',
    title: 'Real-time games',
    parts: [
      'realtime',
      'api:Realtime',
      'api:TickContext',
      'api:TickBotContext',
      'TestMatch.advance',
      'play/pad',
      'ui/playfield',
      'ui/padsend',
    ],
    words: w(
      'real.?time|arcade|action game|reflex|reaction|twitch|snake\\b|pong|breakout|tetris|flappy|runner|platformer|dodg|falling|asteroid|space invaders|shooter|shoot.em|whack|endless|catch(ing)? (falling|the falling)|steer|timed action|in real time|paddle|air hockey|arena|joystick|d-pad|fast.paced|pinball|bumper|slot cars?|race ?tracks?|car racing|racing (game|track|circuit)|go-?karts?\\b',
    ),
    with: ['aim', 'sounds'],
  },
  {
    id: 'sports',
    title: 'Team sports',
    parts: [
      'play/sport',
      'play/team',
      'play/squad',
      'play/sportplay',
      'play/sportparts',
      'play/keepers',
      'ui/sport',
      'ui/sportplay',
      'ui/sportSounds',
    ],
    words: w(
      'team sports?|sports? game|soccer|football|hockey|basketball|handball|lacrosse|rugby|volleyball|dodgeball|netball|water polo|kabaddi|capture the flag|flying disc|frisbee|teammates?\\b|[2-5] ?v ?[2-5]\\b|(two|three|four|five) on (two|three|four|five)|goalie|goalkeeper|baseball|softball|kickball|innings',
    ),
    with: ['realtime'],
  },
  {
    id: 'freeplay',
    title: 'Free-for-all arenas',
    parts: ['play/freeplay', 'ui/freeplay'],
    words: w(
      'free.?for.?all|death ?match|battle royale|last (one|player|man|person) standing|every (one|player|man) for (them|him|her)sel|boomerangs?\\b|power.?ups?\\b|arena (brawl|battle|fight|shooter)|brawler|knock(ing)? (each other|rivals|opponents) out',
    ),
    with: ['realtime', 'sports'],
  },
  {
    id: 'mallets',
    title: 'Mallets and pucks',
    parts: ['play/mallet'],
    words: w(
      'air.?hockey|table hockey|mallets?\\b|pucks?\\b|strikers? and|drag(ging)? (a |your )?(paddle|striker)',
    ),
    with: ['realtime'],
  },
  {
    id: 'arenamaps',
    title: 'Arena terrain',
    parts: ['play/arenamap', 'ui/arenamap'],
    words: w(
      'capture the flag|death ?match|free.for.all (arena|shooter|brawl)|arena (terrain|maps?|obstacles?|shooter|brawl|cover)|(random|generated|procedural|symmetric(al)?|mirrored) arenas?|(obstacles?|cover|terrain|walls?) (in|on|across|for) (an? |the )?(arena|field|court)|line of sight|take cover|hide behind|king of the hill|paintball|laser tag',
    ),
    with: ['realtime'],
  },
  {
    id: 'layouts',
    title: 'Generated layouts',
    parts: ['play/generate', 'play/tracks'],
    words: w(
      'procedural|roguelike|rogue-like|infinite|endless|random(ly)?[ -](generat|layout|level|board|map|table|course|track|maze|dungeon|island|arena)|randomi[sz]ed (layout|level|board|map|course|track)|generat(e|ed|es|ing) (a |new |random |the )?(layout|level|board|map|table|course|track|maze|dungeon|island|arena)|(new|different|unique|fresh) (layout|level|board|map|table|course|track|maze|dungeon)s? (each|every|for each|for every)|(layout|level|board|map|course|track|maze|dungeon)s? (that )?(changes?|differs?|varies|vary) (each|every)|level generat|map generat|pinball|slot cars?|race ?tracks?|race course|car racing|racing (game|track|circuit)|go-?karts?\\b|golf|putting|fairway|bunker',
    ),
  },
  {
    id: 'mazes',
    title: 'Mazes',
    parts: ['play/maze'],
    words: w(
      'mazes?\\b|labyrinth|dungeons?\\b|corridors?\\b|passageways?\\b|pac-?man|find (the|your|a) way out|escape (from )?(a|the) (hedge|cave|castle)',
    ),
    with: ['logic'],
  },
  {
    id: 'abilities',
    title: 'Strategy games with abilities',
    parts: ['play/abilities', 'ui/abilities'],
    words: w(
      'abilit|superpowers?|special powers?|cast(ing)? spells?|mana\\b|tactic|roguelike|rogue-?lite|dungeon|rpg\\b|tower defen[cs]e|defend|defen[cs]e|invad|invasion|co-?op|cooperative|heroes|hero\\b|playable characters?|choose (a |your )?(character|hero)|loadout|strategy (board |card )?game|waves? of',
    ),
    with: ['cards', 'boards', 'effects'],
  },
  {
    id: 'territory',
    title: 'Territory maps',
    parts: ['play/territory'],
    words: w(
      'territor|conquest|conquer|(like|of|called|version of|style of|simple|simplified|simpler|board game) risk\\b|risk[- ](style|like|board|clone|game)|risk-?(like|style)|world domination|area (control|majority)|provinces?\\b|kingdoms?\\b|empires?\\b|armies|army\\b|troops?\\b|wargame|war game|diplomacy|regions? (on|of) (a |the )?map|map (of|with|divided into|split into) (regions|countries|areas|provinces)|(generated|random|procedural|fantasy|fictional|invented|made-up) (world )?maps?|terrain|choke[ -]?points?|kingdom|strategy map|map of (land|territor)|isthmus|archipelago',
    ),
  },
  {
    id: 'maps',
    title: 'Map games',
    parts: ['play/geo', 'ui/map'],
    words: w(
      'geograph|atlas\\b|maps?\\b|globe\\b|continents?\\b|countries|latitude|longitude|capitals?\\b',
    ),
  },
  {
    id: 'rivers',
    title: 'Rivers and streams',
    parts: ['play/river', 'play/heights'],
    words: w(
      'rivers?\\b|riverbed|height ?maps?|hillsides?\\b|terraces?\\b|streams?\\b|streambed|creeks?\\b|brooks?\\b|tributar|downstream|upstream|watershed|estuaries|estuary|river delta|canals?\\b|irrigat|sluice|dams?\\b|rafts?\\b|rafting|canoe|kayak|waterways?|water ?mills?|valleys?\\b|forking|branching (path|route|channel|course|map)',
    ),
    with: ['layouts'],
  },
  {
    id: 'drawing',
    title: 'Drawing games',
    parts: [
      'play/drawing',
      'play/relay',
      'ui/drawing',
      'api:CarryOn',
      'GameDef.carryOn',
      'TestMatch.carryOn',
    ],
    words: w(
      'drawing|draw (a |an |the |some )?(picture|prompt|word|thing|object|it\\b|what|something|for)|sketch|doodl|freehand|scribbl|picture charades|paint(ing)?\\b|canvas',
    ),
  },
  {
    id: 'votes',
    title: 'Community voting',
    with: ['submissions'],
    parts: [
      'api:VoteRules',
      'api:VoteBoard',
      'api:EntryFormat',
      'api:VoteStyle',
      'api:Judging',
      'api:ScenePaint',
      'api:SceneShape',
      'api:Scene',
      'api:Entry',
      'api:Sample',
      'api:Dealt',
      'api:Deal',
      'StartContext.dealt',
      'StartContext.challenge',
      'StartContext.entered',
      'TestOptions.dealt',
      'TestOptions.challenge',
      'TestOptions.entered',
      'TestMatch.entries',
      'play/scene',
      'ui/scene',
    ],
    words: w(
      'vote on|voted on|votes? for (the|their|each)|community|rate (each|other|one)|rating|judg|contest|competition|haiku|poem|poetry|caption|creative|submission|entries|would you rather|leaderboard.*vot|players vote',
    ),
  },
  {
    id: 'sideways',
    title: 'Sideways play and tilt',
    parts: ['view/room', 'view/tilt:useTilt'],
    words: w(
      'landscape (mode|orientation|layout|view|play)|in landscape|horizontal(ly)?\\b|sideways|orientation|widescreen|wide screen|full.?screen|fill(s|ing)? the (whole )?screen|tilt|forehead|heads.?up|charades',
    ),
  },
  {
    id: 'sounds',
    title: 'More sounds',
    parts: [
      'ui/sounds:KnockSound',
      'ui/sounds:BounceSound',
      'ui/sounds:SlideSound',
      'ui/sounds:WhooshSound',
      'ui/sounds:ChimeSound',
      'ui/sounds:DrumSound',
      'ui/sounds:LoopSound',
      'ui/sound:useSoundLoop',
    ],
    words: w(
      'sounds?\\b|audio|sfx|nois|music|melod|chimes?\\b|drums?\\b|sports?\\b|soccer|football|hockey|basketball|tennis|baseball|bowling|racing|race cars?|coins?\\b|treasure|jump|splash',
    ),
  },
  {
    id: 'previews',
    title: 'Link previews',
    parts: ['summary', 'TestMatch.summary'],
    words: w('link preview|previews?\\b|summary\\.ts|defineSummary|share card|unfurl'),
  },
  {
    id: 'mini',
    title: 'Mini mode',
    parts: ['mini'],
    reference: 'mini.txt',
    words: w(
      'mini[ -]?(mode|view|version|variant|game mode)\\b|mini\\.ts|defineMini|(home ?screen|phone|ios|android) widgets?|as a widget|widget (mode|version|view|support)|for (the |a )?widgets?\\b|(on|from) (the |my |your )?home ?screen|(smart|apple) ?watch|on (a|my|the|your) (watch|wrist)|voice (control|play|mode)|hands.?free|play(able)? by voice',
    ),
  },
];

const OPEN = '<!-- topic ';
const CLOSE = '<!-- /topic -->';
const BLOCK = /<!-- topic (\w+) -->\n([\s\S]*?)\n<!-- \/topic -->\n*/g;

/** Marks text in the reference as belonging to one topic. */
export const inTopic = (id: string, text: string) => `${OPEN}${id} -->\n${text}\n${CLOSE}`;

/** Whether a kit declaration belongs to topic `t`. */
export const inParts = (t: Topic, file: string, name: string) =>
  t.parts.some(
    (p) => p === file || p === `${file}:${name}` || (p === 'realtime' && file.startsWith(p)),
  );

/** The topic a kit declaration belongs to, or null for the shared core. */
export function topicOf(file: string, name: string): string | null {
  return TOPICS.find((t) => inParts(t, file, name))?.id ?? null;
}

/** The topics a member of a shared declaration belongs to. None means the core. */
export const topicsOfMember = (member: string): string[] =>
  TOPICS.filter((t) => t.parts.includes(member)).map((t) => t.id);

const IMPORT = /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*['"]zolvery['"]/g;
const DECLARED = /^(?:<|function |const |type |interface |class )(\w+)/gm;

export interface Reference {
  /** Every topic's text, without markers. */
  all: string;
  /**
   * The core and the topics a request needs: those its words call for and
   * those the game's code already uses.
   */
  pick(asked: string, code: string): string;
}

export function readReference(text: string): Reference {
  const owner = new Map<string, string>();
  const present = new Set<string>();
  for (const [, id, body] of text.matchAll(BLOCK)) {
    present.add(id);
    for (const [, name] of body.matchAll(DECLARED)) owner.set(name, id);
  }
  const all = text.replace(BLOCK, '$2\n\n').trimEnd();
  return {
    all,
    pick(asked, code) {
      if (!present.size) return text;
      const want = new Set<string>();
      const add = (id: string) => {
        if (want.has(id)) return;
        want.add(id);
        for (const more of TOPICS.find((t) => t.id === id)?.with ?? []) add(more);
      };
      for (const t of TOPICS) if (t.words.test(asked)) add(t.id);
      for (const [, list] of code.matchAll(IMPORT))
        for (const name of list.match(/\w+/g) ?? []) {
          const id = owner.get(name);
          if (id) add(id);
        }
      if (/\brealtime\s*:/.test(code)) add('realtime');
      if (/\bvotes\s*:/.test(code)) add('votes');
      if (/\bcarryOn\s*:/.test(code)) add('submissions');
      if (/\bonSteer\b/.test(code)) add('logic');
      if (/\borientation\s*:\s*['"]any/.test(code)) add('sideways');
      if (/\b(?:playSound|useSound)\b/.test(code)) add('sounds');
      const out = text
        .replace(BLOCK, (_, id: string, body: string) => (want.has(id) ? `${body}\n\n` : ''))
        .trimEnd();
      const left = TOPICS.filter((t) => present.has(t.id) && !want.has(t.id));
      if (!left.length) return out;
      return `${out}\n\n## Left out\n\nThe kit also has parts for ${left.map((t) => t.title.toLowerCase()).join('; ')}. They aren't listed here. Build with what is listed.`;
    },
  };
}

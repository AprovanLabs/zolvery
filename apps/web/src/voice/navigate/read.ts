// Understands spoken commands for the app around its games. Nearly all are
// settled here on the device. The model sees only short commands that sound
// meant for the app, beside a few controls whose words are public.
import { CATEGORIES, CATEGORY_INFO, type GameSummary } from 'zolvery/platform';
import type { MiniAction, MiniDescription, MiniFrame, Move } from 'zolvery/runtime';
import {
  describeChoice,
  distinctLabels,
  fixedCommand,
  gameWords,
  inDigits,
  matchKnown,
  NAVIGATING,
  numberAt,
  ordinalOf,
  plainWords,
  VOICE_LIMITS,
  type VoiceIcon,
} from 'zolvery/voice';
import type { AreaReading, AreaStep, VoiceArea } from '../areas/types';
import { type Choice, choicesOf, type Moment } from '../choices';
import { bare, type Catalog, type Found, type Shelf } from './catalog';

/** One control on the page. */
export interface Target {
  /** What it is called, such as "Start game" or "Chess". */
  name: string;
  kind: 'link' | 'button' | 'switch' | 'option' | 'menu' | 'number' | 'text';
  /** Other names it answers to. */
  also?: string[];
  /** The group or setting it belongs to, such as "Difficulty". */
  group?: string;
  /** Whether a switch or an option is on. */
  on?: boolean;
  /** The current value of a menu or number. */
  value?: string;
  /** Where a link leads inside the app. */
  to?: string;
  /** The game it opens. */
  game?: string;
  /** The page's main action. */
  main?: boolean;
  /** The way back in the top bar. */
  back?: boolean;
  /** A small control beside another, left out of lists for the model. */
  minor?: boolean;
  /** Whether its words are the same for everyone, so a model may read them. */
  open?: boolean;
  /** Whether it is in view now. */
  seen?: boolean;
  /** Why it always asks first. */
  caution?: string;
  /** Why it can't be used by voice. */
  refuse?: string;
  range?: [number, number];
  /** Uses it. Resolves to a reason when that failed. */
  press(): string | undefined | Promise<string | undefined>;
  /** Sets a number. */
  enter?(n: number): string | undefined;
  /** The options of a closed menu. */
  menu?: { labels: string[]; choose(i: number): string | undefined };
  /** Whether it stands in the top bar. */
  bar?: boolean;
}

/** Somewhere in the app that can be asked for from anywhere. */
export interface Place {
  name: string;
  to: string;
  also?: string[];
}

export type Way = 'up' | 'down' | 'top' | 'bottom' | 'left' | 'right';

/** The page as it stands. */
export interface Screen {
  /** What kind of page it is, in words a model may read. */
  about: string;
  /** Whether a dialog or menu is open over the page. */
  layer: boolean;
  targets: Target[];
  places: Place[];
  catalog: Catalog | null;
  go(to: string): void;
  /** Goes back. False when there is nowhere to go. */
  back(): boolean;
  close(): void;
  /** False when it can't scroll that way. */
  scroll(way: Way): boolean;
  /** Whether this page is part of the catalog. */
  browsing: boolean;
  /** Whether the catalog's search can be used here. */
  searches: boolean;
  /** Shows the results of a search. */
  search(q: string): void;
}

// ---- Words

const POLITE =
  /^(?:(?:um+|uh+|er|erm|hmm+|oh|okay|ok|alright|all right|so|well|now|and|then|hey|please|just|can you|could you|would you|will you|can i|could i|i want to|i wanna|i would like to|i'd like to|id like to|i'd like|i would like|i want|i need to|let's|lets|let me|we should|go ahead and) )+(?=\S)/;
const TAIL = /(?: (?:please|thanks|thank you|now|for me))+$/;

/** What was said, without politeness around it. */
export const command = (heard: string) =>
  plainWords(heard.replace(/&/g, ' and ')).replace(POLITE, '').replace(TAIL, '');

const PRESS =
  /^(?:click on|click|tap on|tap|press on|press|hit|push|select|choose|pick|open up|open|go to|goto|go into|take me back to|take me to|take me|bring me to|go back to|back to|go with|go|navigate to|head to|jump to|switch to|visit|view|see|show me|show|check out|look at|launch|use|give me|get me|bring up|pull up) (?=\S)/;
const PLAY =
  /^(?:play a game of|play some|play|start a game of|start playing|start|try|begin) (?=\S)/;
const ARTICLE = /^(?:the|my|a|an|some) (?=\S)/;
const NOUN =
  / (?:button|link|tab|page|screen|option|menu|switch|toggle|setting|icon|section|category)$/;

/** One spelling for words that sound or mean alike. */
export function keyOf(t: string): string {
  return inDigits(
    t
      .replace(/&/g, ' and ')
      .replace(/(\d)\.(\d)/g, '$1 point $2')
      .replace(/(\d)s\b/g, '$1 s'),
  )
    .map((w) =>
      w
        .replace(/'/g, '')
        .replace(/^favourite/, 'favorite')
        .replace(/^(?:sec|secs|seconds?)$/, 's'),
    )
    .join(' ');
}
const tight = (t: string) => t.replace(/ /g, '');
const article = (t: string) => t.replace(ARTICLE, '');

const SMALL = new Set(
  'a an the my your to of for on in at and or with this that it is me i you up'.split(' '),
);
const telling = (t: string) =>
  keyOf(t)
    .split(' ')
    .filter((w) => w && !SMALL.has(w));

/** Other ways to ask for common controls. */
const ALSO: [RegExp, string[]][] = [
  [
    /^start (game|practice|playing)$/,
    [
      'start',
      'begin',
      'start the game',
      'begin game',
      'play now',
      'lets go',
      'lets play',
      'go',
      'play',
    ],
  ],
  [/^continue\b/, ['continue', 'resume', 'keep playing', 'carry on']],
  [
    /^play (today|this week)/,
    ['daily', 'play daily', 'daily game', 'todays game', 'play todays game', 'today'],
  ],
  [/^play again$/, ['again', 'new game', 'another game', 'one more', 'rematch', 'replay']],
  [/^restart$/, ['restart game', 'restart the game', 'start over']],
  [
    /^rules$/,
    [
      'how to play',
      'how do i play',
      'how does this work',
      'instructions',
      'game rules',
      'read the rules',
    ],
  ],
  [
    /^(scores|details)$/,
    [
      'scores',
      'score',
      'leaderboard',
      'leaderboards',
      'standings',
      'details',
      'info',
      'about',
      'preferences',
      'game settings',
    ],
  ],
  [/^more$/, ['menu', 'more options', 'more actions']],
  [/^more settings$/, ['game settings', 'all settings', 'more options']],
  [/^change settings$/, ['game settings', 'setup']],
  [/^filter$/, ['filters', 'filter games', 'sort', 'sort games']],
  [
    /^clear (all|filters)$/,
    ['clear filters', 'clear all filters', 'reset filters', 'remove filters', 'clear'],
  ],
  [/^clear search$/, ['clear', 'reset search']],
  [/^show (\d+|more)/, ['show more', 'more', 'see more', 'load more']],
  [/^show \d+ games?$/, ['show games', 'show results', 'apply', 'done', 'apply filters']],
  [/^see all/, ['see all', 'show all', 'view all', 'all']],
  [/^try again$/, ['retry']],
  [
    /^mute sound$/,
    [
      'mute',
      'mute the sound',
      'sound off',
      'turn off sound',
      'turn sound off',
      'turn off the sound',
      'turn the sound off',
    ],
  ],
  [
    /^turn sound on$/,
    ['unmute', 'sound on', 'turn on sound', 'turn on the sound', 'turn the sound on'],
  ],
  [/^favorite$/, ['favorite this', 'favorite this game', 'add to favorites', 'like this game']],
  [/^next featured$/, ['next', 'next one']],
  [/^previous featured$/, ['previous', 'previous one']],
  [/^share$/, ['share this', 'share game', 'share this game']],
  [/^close$/, ['close this', 'close it', 'dismiss', 'done', 'exit']],
  [/^dismiss$/, ['close', 'close this']],
  [/^sign out$/, ['log out', 'logout', 'sign off']],
  [/^multiplayer$/, ['online', 'play online', 'play with friends', 'with friends']],
  [/^local$/, ['offline', 'play offline', 'single player']],
  [
    /^voice$/,
    [
      'voice control',
      'voice mode',
      'turn on voice control',
      'turn voice control on',
      'play by voice',
      'enable voice control',
    ],
  ],
  [
    /^touch$/,
    ['touch mode', 'turn off voice control', 'turn voice control off', 'disable voice control'],
  ],
  [/^open a table$/, ['open table', 'create a table', 'create table', 'host a game', 'host']],
  [/^not now$/, ['later', 'skip']],
  [/^view public profile$/, ['profile', 'public profile']],
  [/^a z$/, ['alphabetical', 'alphabetically', 'a to z', 'sort a to z']],
];

/** Other ways to ask for the control called `name`. */
export function alsoFor(name: string): string[] {
  const k = keyOf(name);
  const out = ALSO.filter(([r]) => r.test(k)).flatMap(([, l]) => l);
  const fav = /^favorite (.+)$/.exec(k);
  if (fav) out.push(`add ${fav[1]} to favorites`, `unfavorite ${fav[1]}`);
  const all = /^see all (.+)$/.exec(k);
  if (all) out.push(`all ${all[1]}`, `more ${all[1]}`, `show all ${all[1]}`);
  return out;
}

const SCROLLS: [RegExp, Way][] = [
  [
    /^(?:(?:scroll|go|move|jump|take me)(?: back)?(?: up)?(?: to)?(?: the)? (?:very )?top(?: of the page)?|top|top of the page)$/,
    'top',
  ],
  [
    /^(?:(?:scroll|go|move|jump|take me)(?: down)?(?: to)?(?: the)? (?:very )?(?:bottom|end)(?: of the page)?|bottom|bottom of the page)$/,
    'bottom',
  ],
  [
    /^(?:(?:scroll|move|go|swipe|slide)(?: (?:a (?:bit|little)|further|more|all the way))? ?(?:down|downwards?)(?: (?:a (?:bit|little)|more|further|the page))?|scroll|page down|down|keep scrolling|keep going)$/,
    'down',
  ],
  [
    /^(?:(?:scroll|move|go|swipe|slide)(?: back)?(?: (?:a (?:bit|little)))? ?(?:up|upwards?)(?: (?:a (?:bit|little)|more|further|the page))?|page up|up)$/,
    'up',
  ],
  [/^(?:scroll|swipe|slide|move) (?:to the )?left$/, 'left'],
  [/^(?:scroll|swipe|slide|move) (?:to the )?right$/, 'right'],
];
const BACK =
  /^(?:(?:go |take me |navigate |head )?back(?:wards)?(?: (?:a|one) (?:page|step|screen))?|(?:go |return )?(?:to )?(?:the )?(?:previous|last) (?:page|screen)|return|(?:leave|exit) (?:this |the )?(?:game|page|match)|exit|quit(?: (?:this|the))? (?:game|match)|get out(?: of here)?)$/;
const BEGIN =
  /^(?:play|start|begin|go|play now|start now|lets go|let's go|lets play|let's play|i'm ready|im ready|ready)$/;
const CLOSE =
  /^(?:close|dismiss|hide|exit|shut)(?: (?:this|that|it|the))?(?: (?:dialog|window|menu|popup|pop up|modal|panel|sheet|list|box|rules|settings|filters?))?$|^(?:done|im done|i'm done|got it|escape)$/;
const SEARCH_OPEN =
  /^(?:search|find|look up|open search|search games|search for (?:a )?games?|find (?:a )?games?|look for (?:a )?games?|new search|start a search)$/;
const SEARCH =
  /^(?:search(?: (?:the )?(?:games|catalog|catalogue))?(?: for)?|find(?: me)?|look(?:ing)? for|look up|look for|i'm looking for|im looking for|are there any|do you have(?: any)?|what) (.+?)(?: do you have| are there)?$/;
const BROWSE =
  /^(?:show(?: me)?|browse|list|give me|i want|i'd like|i would like|let me see|what about|how about|something|play(?: some)?|open|see|go to|take me to) (.+)$/;
const NUMBERS =
  /^(?:show|display|turn on|give me)(?: me)?(?: the)? (?:numbers|labels|tags)$|^numbers$/;
const UNNUMBER = /^(?:hide|remove|turn off|clear|stop showing)(?: the)? (?:numbers|labels|tags)$/;
const FLIP_ON =
  /^(?:turn on|switch on|enable|activate|check|tick) (.+)$|^(?:turn|switch|set|put) (.+?) (?:to )?on$/;
const FLIP_OFF =
  /^(?:turn off|switch off|disable|deactivate|uncheck|untick) (.+)$|^(?:turn|switch|set|put) (.+?) (?:to )?off$/;
const SET = /^(?:set|change|make|switch|put|turn) (?:the )?(.+?) (?:to|as|on|=) (.+)$/;
const NUMBERED = /^(?:(?:number|item|option|choice|no) )?(\S+(?: \S+)?)$/;

/** The number a short phrase gives, or null. */
function numberIn(t: string): number | null {
  const w = t.split(' ');
  const nth = w.length === 1 ? ordinalOf(w[0]) : null;
  if (nth) return nth;
  const n = numberAt(w, 0);
  return n && n.end === w.length ? n.n : null;
}
const picked = (t: string) => {
  const m = NUMBERED.exec(
    t
      .replace(PRESS, '')
      .replace(ARTICLE, '')
      .replace(/ (?:one|game)$/, ''),
  );
  return m ? numberIn(m[1]) : null;
};

/** Ways of asking that make a phrase sound meant for the app. */
const ASKING =
  /\b(?:open|close|go|take me|get me|bring|show|look|click|tap|press|select|choose|pick|switch|turn|change|set|make|start|begin|launch|play|continue|resume|scroll|back|home|search|find|filter|sort|settings?|menu|page|button|share|send|help|rules|scores?|leaderboard|account|profile|favou?rites?|games?|puzzles?|match|next|previous|restart|again|enable|disable|browse|leave|exit|quit|join|invite|log|sign|mute|sound|where|how do|how does|can we|could we|can you|could you|i want|i.d like|let.s|something|kick)\b/;
/** Parts of the catalog offered to the model. */
const COMMON = new Set([
  'All games',
  'All categories',
  'Daily games',
  'Solo games',
  'Multiplayer games',
  'Quick games',
  'Newest games',
]);
/** Longest phrase sent to the model. */
const LONGEST = 12;

/** Said alone during a match, these still mean the controls around it. */
const BESIDE =
  /^(rules|how to play|how do i play|how does this work|instructions|game rules|read the rules|leaderboard|leaderboards|standings|details|game settings|change settings|restart|restart (the )?game|mute (the )?sound|unmute|turn (the )?sound (on|off)|turn (on|off) (the )?sound|sound (on|off)|share|share (this|this game|game)|favorite this( game)?|add to favorites|more options|turn off voice control|turn voice control off|disable voice control|touch mode)$/;

/** Which of a menu's options `said` names, or -1. */
function optionIn(labels: readonly string[], said: string): number {
  const k = keyOf(article(said));
  return labels.findIndex((l) => tight(keyOf(l)) === tight(k) || keyOf(article(keyOf(l))) === k);
}

// ---- Choices

const FRAME: MiniFrame = {
  shown: { parts: [], taps: [], picks: [], sides: [], private: false },
  held: {},
  me: 0,
  seats: 0,
  turn: [0],
  over: false,
  won: false,
  winners: [],
  stuck: false,
};

const clip = (t: string, n = 60) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);
const lower = (t: string) => (/^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t);

function labelOf(t: Target): string {
  const name = clip(t.name);
  switch (t.kind) {
    case 'switch':
      return `Turn ${t.on ? 'off' : 'on'} ${lower(name)}`;
    case 'link':
      return t.game && !/^(play|continue|resume|see|start|open|back|go)\b/i.test(name)
        ? `Open ${name}`
        : name;
    case 'option':
      return t.group && (name.length < 4 || /^\d/.test(name)) ? `${t.group}: ${name}` : name;
    default:
      return name;
  }
}
function iconOf(t: Target): VoiceIcon {
  if (t.back) return 'left';
  if (t.main) return 'yes';
  if (t.kind === 'switch') return 'swap';
  if (t.kind === 'menu' || t.kind === 'option') return 'choose';
  if (t.kind === 'number') return 'number';
  if (t.kind === 'text') return 'word';
  return t.kind === 'link' ? 'right' : 'choose';
}
function toldOf(t: Target): string {
  const about: string[] = [];
  if (t.group) about.push(t.group);
  if (t.kind === 'menu' && t.value)
    about.push(
      `setting, now ${t.value}`,
      ...(t.menu ? [`choices: ${t.menu.labels.slice(0, 5).join(', ')}`] : []),
    );
  if (t.kind === 'option' && t.on) about.push('chosen now');
  if (t.main) about.push('main action');
  if (t.back) about.push('leaves this page');
  const also = t.also?.filter((a) => keyOf(a) !== keyOf(t.name)).slice(0, 3);
  return describeChoice({ label: t.back ? 'Go back' : labelOf(t), about, aliases: also });
}

const SEARCH_HINT = 'What should I look for?';
const TYPE_IT = 'Type that in yourself';

export interface Reading {
  moment: Moment;
  /** Runs what a move of this moment stands for. */
  run(move: Move): Promise<{ ok: true } | { ok: false; reason: string }>;
  /** What `heard` means, settled on the device. `strict` takes only unmistakable commands. */
  read(heard: string, strict?: boolean): AreaReading | null;
}

/** Most controls numbered at once. */
const MOST_NUMBERS = 40;

/** Builds the choices of one screen and the reader for them. */
export function readingOf(s: Screen): Reading {
  const acts: (() => string | undefined | Promise<string | undefined>)[] = [];
  const move = (fn: (typeof acts)[number]): Move => ['act', acts.push(fn) - 1];

  // ---- The controls on screen, as the actions of a moment.
  const labels = distinctLabels(
    s.targets.map((t) => ({ label: labelOf(t), about: t.group ? [t.group] : [] })),
  );
  const keys = s.targets.map((t) =>
    [...new Set([t.name, ...(t.also ?? [])].map(keyOf))].filter(Boolean),
  );
  const actions: MiniAction[] = s.targets.map((t, i) => ({
    kind: 'move',
    label: labels[i],
    icon: iconOf(t),
    targets: [i],
    move: move(() => (t.refuse ? t.refuse : t.press())),
    ...(t.caution ? { caution: t.caution } : {}),
    ...(t.kind === 'menu' ? { quick: true as const } : {}),
  }));
  const told: MiniAction[] = s.targets.map((t, i) => ({
    ...actions[i],
    label: t.open ? labelOf(t) : '',
  }));
  const describe = (list: MiniAction[]): MiniDescription => ({
    label: 'Zolvery',
    turn: '',
    status: s.about,
    sides: [],
    groups: [],
    actions: list,
  });

  const byTarget = new Map<number, Choice>();
  const at = (c: Choice) => c.touch?.targets[0] ?? -1;
  const of = (i: number) => byTarget.get(i)!;

  /** A choice made up for one command. */
  function made(
    label: string,
    icon: VoiceIcon,
    fn: () => string | undefined | Promise<string | undefined>,
    more: Partial<Choice> & { target?: number } = {},
  ): Choice {
    const { target, ...rest } = more;
    const m = move(fn);
    return {
      label,
      text: label,
      icon,
      move: m,
      names: [plainWords(label)],
      ...(target !== undefined && target >= 0
        ? { touch: { m: moment, a: actions[target], targets: [target] } }
        : {}),
      ...rest,
    };
  }
  const step = (
    label: string,
    icon: VoiceIcon,
    area: Omit<AreaStep, 'area'>,
    target = -1,
  ): Choice => ({
    label,
    text: label,
    icon,
    names: [],
    next: { area: { area: 'page', ...area } },
    ...(target >= 0 ? { touch: { m: moment, a: actions[target], targets: [target] } } : {}),
  });
  const one = (list: Choice[]): AreaReading | null =>
    !list.length
      ? null
      : list.length === 1
        ? { go: list[0] }
        : { ask: list.slice(0, VOICE_LIMITS.options) };

  /** Uses a control, or explains why that can't be done. */
  function use(i: number): AreaReading {
    const t = s.targets[i];
    if (t.refuse) return { say: t.refuse };
    if (t.kind === 'text') return { say: TYPE_IT };
    if (t.kind === 'number') {
      const [lo, hi] = t.range ?? [0, 999];
      return {
        go: step(
          t.name,
          'number',
          {
            hint: `Say a number from ${lo} to ${hi}`,
            among: [],
            alone: true,
            state: { number: i },
          },
          i,
        ),
      };
    }
    return { go: of(i) };
  }
  const useAll = (list: number[]): AreaReading | null => {
    if (list.length === 1) return use(list[0]);
    const usable = list.filter((i) => !s.targets[i].refuse && s.targets[i].kind !== 'text');
    if (list.length && !usable.length) return use(list[0]);
    return one(usable.map(of));
  };

  /** Offers controls that sound like what was said. */
  function guess(near: number[]): AreaReading {
    const t = s.targets[near[0]];
    if (near.length === 1 && (t.refuse || t.kind === 'text')) return use(near[0]);
    return { ask: near.slice(0, 3).map(of) };
  }

  /** Narrows several matches: those in view, then the main one. */
  function narrow(list: number[]): number[] {
    if (list.length < 2) return list;
    const major = list.filter((i) => !s.targets[i].minor);
    let l = major.length ? major : list;
    const seen = l.filter((i) => s.targets[i].seen);
    if (seen.length) l = seen;
    const main = l.filter((i) => s.targets[i].main);
    if (main.length === 1) return main;
    return l;
  }

  const every = s.targets.map((_, i) => i);
  /** Controls called exactly `said`. */
  function named(said: string, among = every): number[] {
    const forms = new Set([
      keyOf(said),
      keyOf(article(said)),
      keyOf(article(said).replace(NOUN, '')),
    ]);
    forms.delete('');
    const tights = new Set([...forms].map(tight));
    const fits = (k: string) => forms.has(k) || forms.has(article(k)) || tights.has(tight(k));
    const own = among.filter((i) => fits(keys[i][0] ?? ''));
    if (own.length) return narrow(own);
    const also = among.filter((i) => keys[i].some(fits));
    if (also.length) return narrow(also);
    // "Difficulty hard" or "hard difficulty".
    return narrow(
      among.filter((i) => {
        const g = s.targets[i].group && keyOf(s.targets[i].group!);
        const k = keys[i][0];
        return !!g && !!k && (fits(`${g} ${k}`) || fits(`${k} ${g}`) || fits(`${g} to ${k}`));
      }),
    );
  }
  /** Controls whose names hold every word said. */
  function partly(said: string): number[] {
    const w = telling(said);
    if (!w.length || w.join('').length < 3) return [];
    const hits = every.filter((i) => {
      const have = new Set(telling(s.targets[i].name));
      return w.every((x) => have.has(x) || have.has(`${x}s`) || have.has(x.replace(/s$/, '')));
    });
    return hits.length <= VOICE_LIMITS.options ? narrow(hits) : [];
  }
  let known: { name: string; aliases: string[] }[] | undefined;
  function nearly(said: string): number[] {
    known ??= s.targets.map((t) => ({ name: t.name, aliases: t.also ?? [] }));
    const m = matchKnown(said, known, false);
    if (!m) return [];
    return narrow(every.filter((i) => m.names.includes(s.targets[i].name)));
  }

  // ---- Going places.
  const goTo = (label: string, to: string, icon: VoiceIcon = 'right') =>
    made(label, icon, () => {
      s.go(to);
      return undefined;
    });
  const gameChoice = (g: GameSummary) => {
    const i = s.targets.findIndex((t) => t.game === g.slug && !t.minor);
    return i >= 0 ? of(i) : goTo(`Open ${g.manifest.name}`, `/play/${encodeURIComponent(g.slug)}`);
  };
  const shelfChoice = (x: Shelf) => {
    const i = s.targets.findIndex((t) => t.to === x.to);
    const label = x.topic
      ? `Show ${x.topic.category ? `${lower(x.name).replace(/s$/, '')} games` : x.name}`
      : /^\d/.test(x.name)
        ? `Show games for ${x.name}`
        : `Show ${lower(x.name)}`;
    return i >= 0 ? { ...of(i), label } : goTo(label, x.to);
  };
  const found = <T>(f: Found<T> | null, to: (x: T) => Choice): AreaReading | null => {
    if (!f?.hits.length) return null;
    const list = f.hits.map(to);
    return f.exact && list.length === 1 ? { go: list[0] } : { ask: list };
  };
  const placeFor = (said: string) => {
    const k = keyOf(article(said).replace(NOUN, ''));
    return s.places.find((p) =>
      [p.name, ...(p.also ?? [])].some((n) => keyOf(n) === k || keyOf(n) === keyOf(said)),
    );
  };

  function back(): AreaReading {
    if (s.layer) return close();
    const i = s.targets.findIndex((t) => t.back);
    const c = made(
      'Go back',
      'left',
      () => (s.back() ? undefined : "There's nowhere to go back to"),
      { target: i },
    );
    return { go: c };
  }
  const close = (): AreaReading => ({
    go: made(
      'Close',
      'left',
      () => {
        s.close();
        return undefined;
      },
      { quick: true },
    ),
  });
  function scroll(way: Way): AreaReading {
    const label = way === 'top' || way === 'bottom' ? `Scroll to the ${way}` : `Scroll ${way}`;
    const icon: VoiceIcon = way === 'top' ? 'up' : way === 'bottom' ? 'down' : way;
    const end =
      way === 'up' || way === 'top'
        ? "That's the top"
        : way === 'down' || way === 'bottom'
          ? "That's the end"
          : "That doesn't scroll sideways";
    return { go: made(label, icon, () => (s.scroll(way) ? undefined : end), { quick: true }) };
  }

  function searchFor(said: string, asked: boolean): AreaReading | null {
    const c = s.catalog;
    if (!c) return asked ? { say: 'The games are still loading' } : null;
    const q = said.replace(/^(?:for |about )/, '');
    const game = c.game(q) ?? c.game(bare(q));
    const shelf = c.shelf(q);
    if (shelf?.exact && !game?.exact) return found(shelf, shelfChoice);
    const words = c.words(q) ?? c.words(bare(q));
    if (words)
      return {
        go: made(`Search for ${words}`, 'right', () => {
          s.search(words);
          return undefined;
        }),
      };
    if (game) return found(game, gameChoice);
    if (shelf) return found(shelf, shelfChoice);
    return asked ? { say: 'No games match that' } : null;
  }
  const openSearch = (): AreaReading => ({
    go: step('Search', 'right', {
      hint: SEARCH_HINT,
      among: [],
      alone: true,
      state: { search: true },
    }),
  });

  function numbers(): AreaReading {
    const list = every
      .filter((i) => s.targets[i].seen && !s.targets[i].refuse)
      .slice(0, MOST_NUMBERS);
    if (!list.length) return { say: 'Nothing here to number' };
    const among = list.map((i, n) => {
      const c = use(i);
      const base = 'go' in c ? c.go : made(s.targets[i].name, 'word', () => TYPE_IT, { target: i });
      return { ...base, names: [`${n + 1}`] };
    });
    return {
      go: step('Show numbers', 'number', {
        hint: 'Say a number',
        among,
        numbered: true,
        quiet: true,
        state: { numbers: true },
      }),
    };
  }

  function flip(said: string, on: boolean): AreaReading | null {
    const switches = every.filter(
      (i) => s.targets[i].kind === 'switch' || s.targets[i].on !== undefined,
    );
    let hits = named(said, switches);
    if (!hits.length) {
      const w = telling(said);
      hits = switches.filter(
        (i) => w.length && w.every((x) => telling(s.targets[i].name).includes(x)),
      );
    }
    if (hits.length !== 1) return hits.length ? useAll(hits) : null;
    const t = s.targets[hits[0]];
    if (t.refuse) return { say: t.refuse };
    if (!!t.on === on) return { say: `${clip(t.name)} is already ${on ? 'on' : 'off'}` };
    return { go: of(hits[0]) };
  }

  function setTo(what: string, value: string): AreaReading | null {
    const k = keyOf(article(what));
    const v = keyOf(article(value));
    const options = every.filter((i) => {
      const g = s.targets[i].group;
      return (
        g &&
        (keyOf(g) === k || keyOf(g).includes(k)) &&
        (keys[i].includes(v) || tight(keys[i][0]) === tight(v))
      );
    });
    if (options.length) return useAll(narrow(options));
    const fields = every.filter((i) => ['menu', 'number', 'switch'].includes(s.targets[i].kind));
    let hits = named(what, fields);
    if (!hits.length)
      hits = fields.filter((i) =>
        telling(what).every((x) => telling(s.targets[i].name).includes(x)),
      );
    if (hits.length !== 1) return null;
    const i = hits[0];
    const t = s.targets[i];
    if (t.refuse) return { say: t.refuse };
    if (t.kind === 'switch')
      return /^(on|yes|true)$/.test(v)
        ? flip(t.name, true)
        : /^(off|no|false)$/.test(v)
          ? flip(t.name, false)
          : null;
    if (t.kind === 'number') return enter(i, value);
    if (!t.menu) return null;
    let n = optionIn(t.menu.labels, value);
    if (n < 0) {
      const m = matchKnown(
        value,
        t.menu.labels.map((name) => ({ name })),
        true,
        2,
      );
      if (m?.names.length === 1) n = t.menu.labels.indexOf(m.names[0]);
    }
    return n < 0 ? { say: `${clip(t.name)} has no such choice` } : { go: choose(i, n) };
  }
  const choose = (i: number, n: number) => {
    const t = s.targets[i];
    return made(
      `Set ${lower(t.name)} to ${clip(t.menu!.labels[n], 40)}`,
      'choose',
      () => t.menu!.choose(n),
      { target: i },
    );
  };
  /** An option of a closed menu, named outright: "hard", "4 players", "difficulty hard". */
  function inMenus(said: string): AreaReading | null {
    const k = keyOf(article(said));
    const hits: Choice[] = [];
    for (const i of every) {
      const t = s.targets[i];
      if (!t.menu || t.refuse) continue;
      const g = keys[i][0];
      const inner = k.startsWith(`${g} `)
        ? k.slice(g.length + 1).replace(/^to /, '')
        : k.endsWith(` ${g}`)
          ? k.slice(0, -g.length - 1)
          : k.replace(new RegExp(` ${g.replace(/s$/, '')}s?$`), '');
      const n = optionIn(t.menu.labels, inner);
      // A bare number names too little.
      if (n >= 0 && (inner !== k || !/^\d+$/.test(k))) hits.push(choose(i, n));
    }
    return one(hits);
  }
  function enter(i: number, said: string): AreaReading | null {
    const t = s.targets[i];
    const n = numberIn(said.replace(/(?: players?| rounds?)$/, ''));
    if (n === null || !t.enter) return null;
    const [lo, hi] = t.range ?? [0, 999];
    if (n < lo || n > hi) return { say: `Say a number from ${lo} to ${hi}` };
    return { go: made(`Set ${lower(t.name)} to ${n}`, 'number', () => t.enter!(n), { target: i }) };
  }

  const home = (p: Place) => goTo(p.to === '/' ? 'Go home' : `Go to ${lower(p.name)}`, p.to);

  /** Commands unmistakable enough to take from a match under way. */
  function beside(h: string, led: boolean, rest: string): AreaReading | null {
    if (/^(scroll|page (up|down))/.test(h))
      for (const [r, way] of SCROLLS) if (r.test(h)) return scroll(way);
    const meant = /^(open|show|click|tap|press|go|take me|close|hide|view|see|bring up) /.test(h);
    if (meant || BESIDE.test(h)) {
      const hits = named(h);
      const got = hits.length ? hits : led ? named(rest) : [];
      if (got.length) return useAll(got);
    }
    if (/^(leave|exit|quit) (this |the )?(game|match|page)$|^go back$|^previous page$/.test(h))
      return back();
    if (meant) {
      const p = placeFor(rest);
      if (p) return { go: home(p) };
      const g = s.catalog?.game(rest);
      if (g?.exact) return found(g, gameChoice);
    }
    const asked = /^search for (.+)$/.exec(h);
    return asked && s.searches ? searchFor(asked[1], true) : null;
  }

  function read(heard: string, strict = false): AreaReading | null {
    const h = command(heard);
    if (!h) return null;
    const led = PRESS.test(h);
    const rest = h.replace(PRESS, '');

    if (s.layer && (CLOSE.test(h) || BACK.test(h))) {
      const own = named(h);
      return own.length === 1 && !/^close$/.test(keys[own[0]][0]) ? use(own[0]) : close();
    }
    if (strict) return beside(h, led, rest);
    for (const [r, way] of SCROLLS) if (r.test(h)) return scroll(way);

    if (!s.layer && s.searches && SEARCH_OPEN.test(h)) return openSearch();

    if (NUMBERS.test(h)) return numbers();
    // "Play" and "start" mean the page's main action when it has one of that kind.
    if (BEGIN.test(h)) {
      const main = every.filter(
        (i) => s.targets[i].main && /^(play|start|continue|resume|begin)\b/.test(keys[i][0]),
      );
      if (main.length === 1) return use(main[0]);
    }
    const exact = named(h);
    const exactLed = exact.length ? exact : led ? named(rest) : [];
    if (exactLed.length) return useAll(exactLed);
    if (BACK.test(h)) return back();

    const on = FLIP_ON.exec(h);
    const off = on ? null : FLIP_OFF.exec(h);
    if (on || off) {
      const m = (on ?? off)!;
      const r = flip(m[1] ?? m[2], !!on);
      if (r) return r;
    }
    const set = SET.exec(h);
    if (set) {
      const r = setTo(set[1], set[2]);
      if (r) return r;
    }

    const option = inMenus(rest);
    if (option) return option;

    if (!s.layer) {
      const p = placeFor(rest) ?? placeFor(h);
      if (p) return { go: home(p) };
    }

    const c = s.layer ? null : s.catalog;
    const asked = SEARCH.exec(h);
    if (
      asked &&
      s.searches &&
      !s.layer &&
      (!/^what /.test(h) || / (?:do you have|are there)$/.test(h))
    ) {
      const r = searchFor(asked[1], true);
      if (r) return r;
    }

    if (c) {
      const playing = PLAY.test(h);
      const what = (playing ? h.replace(PLAY, '') : rest).replace(NOUN, '');
      const g = c.game(what);
      // Away from the catalog, a bare name is more likely meant for the page.
      const outward = s.browsing || led || playing;
      if (g?.exact && outward) return found(g, gameChoice);
      const b = BROWSE.exec(h);
      const shelf = c.shelf(b ? b[1] : what);
      // A lone word such as "group" or "die" is too little to leave the page for.
      if (
        shelf?.exact &&
        (b ||
          led ||
          playing ||
          (s.browsing &&
            (h.includes(' ') || shelf.hits.some((x) => keyOf(x.name) === keyOf(what)))))
      )
        return found(shelf, shelfChoice);
      // "The first game" or "second one".
      if (
        /(?:first|second|third|fourth|fifth|last|top|\d(?:st|nd|rd|th)) (?:game|one|result|item|link)$/.test(
          h,
        )
      ) {
        const rows = every.filter((i) => s.targets[i].game && !s.targets[i].minor);
        const w = h.split(' ').at(-2)!;
        const n = w === 'last' ? rows.length : w === 'top' ? 1 : (ordinalOf(w) ?? 0);
        if (rows[n - 1] !== undefined) return use(rows[n - 1]);
      }
      const part = partly(rest);
      if (part.length === 1 && (led || telling(rest).length > 1)) return use(part[0]);
      if (g?.exact) return { ask: g.hits.map(gameChoice) };
      if (g && (led || playing)) return found(g, gameChoice);
      if (part.length > 1 && led) return useAll(part);
      if (led || playing) {
        const near = nearly(what);
        if (near.length) return guess(near);
        const loose = c.game(what, true);
        if (loose) return found(loose, gameChoice);
      }
      if (b && s.searches && /\b(?:games?|puzzles?|something)\b/.test(h)) {
        const shelf = c.shelf(b[1], true);
        if (shelf) return found(shelf, shelfChoice);
        return searchFor(b[1], false);
      }
      return null;
    }
    const part = partly(rest);
    if (part.length === 1) return use(part[0]);
    if (part.length > 1 && (led || s.layer)) return useAll(part);
    if (led || s.layer) {
      const near = nearly(rest);
      if (near.length) return guess(near);
    }
    return null;
  }

  function fixed(heard: string): AreaReading | null {
    const h = plainWords(heard);
    const cmd = fixedCommand(heard);
    const own = every.filter((i) => keys[i][0] === keyOf(h));
    if (cmd === 'undo') {
      if (h === 'go back') return back();
      if (own.length) return useAll(narrow(own));
      return s.layer ? close() : { say: 'Say “go back” to return' };
    }
    if (own.length) return useAll(narrow(own));
    if (cmd === 'cancel') {
      if (s.layer) return close();
      const no = named(h);
      return no.length ? useAll(no) : null;
    }
    if (cmd === 'confirm' && s.layer) {
      const yes = every.filter((i) => s.targets[i].main);
      if (yes.length === 1) return use(yes[0]);
    }
    return null;
  }

  function follow(st: AreaStep, heard: string): AreaReading | null {
    const h = command(heard);
    const state = st.state as { search?: true; number?: number; numbers?: true };
    if (state.search) {
      if (BACK.test(h) || CLOSE.test(h)) return null;
      return searchFor(SEARCH.exec(h)?.[1] ?? h, true);
    }
    if (state.number !== undefined)
      return enter(state.number, h.replace(/^(?:set (?:it )?to|make it|to) /, ''));
    if (state.numbers) {
      if (UNNUMBER.test(h) || CLOSE.test(h))
        return { go: made('Hide numbers', 'number', () => undefined, { quick: true }) };
      const n = picked(h);
      if (n !== null)
        return st.among[n - 1]
          ? { go: st.among[n - 1] }
          : { say: `Say a number from 1 to ${st.among.length}` };
      for (const [r, way] of SCROLLS)
        if (r.test(h)) {
          const out = scroll(way) as { go: Choice };
          return { go: { ...out.go, afterward: 'show numbers' } };
        }
    }
    return null;
  }

  /** The few public controls worth asking the model about, or none. */
  function shortlist(list: readonly Choice[], heard: string): Choice[] {
    const open = list.filter((c) => c.text);
    // Choosing among the options of a question.
    if (list.length <= VOICE_LIMITS.options && list.length < s.targets.length) return open;
    const h = command(heard);
    const said = h.split(' ');
    if (said.length > LONGEST) return [];
    const mine = gameWords([h]);
    const score = (c: Choice) => {
      let n = 0;
      for (const w of gameWords([c.text])) if (mine.has(w)) n++;
      return n;
    };
    const ranked = open
      .map((c, i) => ({ c, i, n: score(c), t: s.targets[at(c)] }))
      .filter((x) => x.n > 0 || !x.t?.minor);
    const hits = ranked.some((x) => x.n > 0);
    if (!hits && !ASKING.test(plainWords(heard))) return [];
    const rank = (x: (typeof ranked)[number]) =>
      x.n * 10 + (x.t?.main ? 3 : 0) + (x.t?.seen ? 2 : 0);
    const extra: Choice[] = [];
    if (!s.layer) {
      const linked = new Set(s.targets.map((t) => t.to));
      for (const p of s.places.slice(0, 6))
        if (!linked.has(p.to))
          extra.push({
            ...home(p),
            text: describeChoice({ label: home(p).label, aliases: p.also?.slice(0, 2) }),
          });
      if (s.searches && !s.targets.some((t) => t.name === 'Search'))
        extra.push({ ...(openSearch() as { go: Choice }).go, text: 'Search for games' });
      if (!s.targets.some((t) => t.back)) extra.push((back() as { go: Choice }).go);
      if (s.catalog && /\b(?:games?|puzzles?|something|play|browse|list)\b/.test(h)) {
        const g = s.catalog.game(bare(h.replace(BROWSE, '$1')), true);
        for (const x of g?.hits ?? []) if (!x.ownerId) extra.push(gameChoice(x));
        for (const x of s.catalog.shelves) {
          const cat = x.topic?.category;
          if (cat)
            extra.push({
              ...shelfChoice(x),
              text: `Browse ${CATEGORIES[cat]} games (${CATEGORY_INFO[cat].about})`,
            });
          else if (!x.topic && COMMON.has(x.name) && !linked.has(x.to))
            extra.push({ ...shelfChoice(x), text: `Show ${x.name.toLowerCase()}` });
        }
      }
    }
    const room = NAVIGATING.choices - extra.length;
    const kept = ranked
      .sort((a, b) => rank(b) - rank(a) || a.i - b.i)
      .slice(0, Math.max(room, 10))
      .sort((a, b) => a.i - b.i)
      .map((x) => x.c);
    const have = new Set(kept.map((c) => c.label));
    const there = new Set(kept.map(at).filter((i) => i >= 0));
    for (const c of extra) if (there.has(at(c))) have.add(c.label);
    return [...kept, ...extra.filter((c) => !have.has(c.label) && !!have.add(c.label))].slice(
      0,
      NAVIGATING.choices,
    );
  }

  function help(list: readonly Choice[]): Choice[] {
    const eg = (label: string): Choice => ({ label, text: label, icon: 'choose', names: [] });
    const seen = list.filter((c) => {
      const t = s.targets[at(c)];
      return (
        t && !t.minor && !t.refuse && !t.back && t.kind !== 'text' && t.seen !== false && !t.bar
      );
    });
    const first = [
      ...seen.filter((c) => s.targets[at(c)].main),
      ...seen.filter((c) => !s.targets[at(c)].main),
    ];
    const out = (first.length ? first : list.filter((c) => s.targets[at(c)]?.bar)).slice(
      0,
      s.layer ? 5 : 3,
    );
    if (s.layer) return [...out, eg('Close')];
    const g = s.catalog?.games.find((x) => !s.targets.some((t) => t.game === x.slug));
    if (s.searches && g) out.push(eg(`Search for ${g.manifest.name}`));
    out.push(eg('Scroll down'), eg('Show numbers'), eg('Go back'));
    if (s.places.some((p) => p.to === '/')) out.push(eg('Go home'));
    if (s.places.some((p) => p.name === 'Settings')) out.push(eg('Open settings'));
    return out.filter((c, i) => out.findIndex((d) => d.label === c.label) === i);
  }

  const area: VoiceArea = {
    name: 'page',
    choices: (_, list) =>
      list.map((c) => {
        const i = at(c);
        const t = s.targets[i];
        // Names stay with the reader, which knows the ways people ask.
        const out: Choice = { ...c, names: [], text: t.open && !t.refuse ? toldOf(t) : '' };
        delete out.grid;
        byTarget.set(i, out);
        return out;
      }),
    read: ({ heard }) => read(heard),
    fixed: ({ heard }) => fixed(heard),
    follow: (st, { heard }) => follow(st, heard),
    shortlist,
    help,
  };
  const moment: Moment = { frame: FRAME, seen: describe(actions), told: describe(told), own: area };
  choicesOf(moment);

  return {
    moment,
    read,
    async run(m) {
      const fn = acts[m[1] as number];
      if (!fn) return { ok: false, reason: 'The page changed' };
      const why = await fn();
      return why ? { ok: false, reason: why } : { ok: true };
    },
  };
}

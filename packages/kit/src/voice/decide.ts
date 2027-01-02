// Turns what a player said into one of the choices a game offers. The same code
// runs on the server and in the browser, whichever model scores the choices.

/** The shared action icons and what each stands for. */
export const VOICE_ICONS = {
  up: 'move up or forward',
  down: 'move down or back',
  left: 'move left',
  right: 'move right',
  move: 'move a piece somewhere, no single direction',
  place: 'place, drop, or put a piece or mark on the board',
  attack: 'capture, take, hit, attack, or steal',
  defend: 'block, protect, guard, or retreat to safety',
  card: 'play or lead a card',
  draw: 'draw or take a card or tile from a pile',
  discard: 'discard or give away a card',
  roll: 'roll or throw dice',
  keep: 'keep, hold, or lock something',
  score: 'score points, bank, or cash in',
  bid: 'bid, bet, raise, or call trump',
  pass: 'pass, skip, or decline',
  challenge: 'challenge, accuse, call a bluff, or vote against',
  yes: 'accept, confirm, agree, or continue',
  swap: 'swap, trade, or exchange',
  build: 'build, buy, or upgrade',
  word: 'spell or enter a word or letter',
  number: 'enter a number',
  choose: 'choose an answer or option',
  undo: 'undo, clear, or go back',
} as const;
export type VoiceIcon = keyof typeof VOICE_ICONS;
export const isVoiceIcon = (v: unknown): v is VoiceIcon =>
  typeof v === 'string' && Object.hasOwn(VOICE_ICONS, v);

/** Bounds on one question, in characters and choices. */
export const VOICE_LIMITS = {
  heard: 200,
  game: 80,
  rules: 400,
  situation: 1500,
  choices: 150,
  choice: 400,
  /** All choices together. */
  total: 16_000,
  /** Choices offered when unsure. */
  options: 3,
} as const;

/** Tighter bounds on a command that moves around the app, which the device mostly settles itself. */
export const NAVIGATING = {
  game: 'Zolvery',
  rules:
    'An app for playing small games. Players browse and search its catalog, open a game, set it up, and start it.',
  choices: 30,
  choice: 120,
  situation: 200,
} as const;

/** What was said and what can be done, in words this player may see. */
export interface VoiceAsk {
  heard: string;
  game: string;
  rules?: string;
  situation?: string;
  /** Each choice as `describeChoice()` writes it. */
  choices: string[];
  /** Set when the choices are controls of the app around its games. */
  app?: true;
}

/** A model's reading of an ask. Every number is a probability from 0 to 1. */
export interface VoiceScores {
  /** One for each choice, in order. */
  choices: number[];
  /** That the words choose none of them. */
  none: number;
  /** That the words clearly single out one choice. Defaults to 1. */
  sure?: number;
  icon?: VoiceIcon;
}

/** Anything that scores choices: a hosted model, a self-hosted one, or one on the device. */
export interface DecisionModel {
  score(ask: VoiceAsk, signal?: AbortSignal): Promise<VoiceScores>;
}

export type VoiceDecision =
  | { kind: 'go'; pick: number; icon?: VoiceIcon }
  | { kind: 'ask'; options: number[]; icon?: VoiceIcon }
  /** `aside` marks words the model is sure choose nothing, as talk in the room does. */
  | { kind: 'miss'; aside?: true };

/** What the player-facing side calls, wherever the model runs. */
export type Decider = (ask: VoiceAsk, signal?: AbortSignal) => Promise<VoiceDecision>;

/** Thresholds tuned on spoken commands. */
export const GATE = { go: 0.8, sure: 0.4, ask: 0.3, option: 0.08, none: 0.5, aside: 0.9 };

const prob = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 1;

/** Checks scores from any model. Null when they don't fit `n` choices. */
export function readScores(v: unknown, n: number): VoiceScores | null {
  if (typeof v !== 'object' || v === null) return null;
  const { choices, none, sure, icon } = v as Record<string, unknown>;
  if (!Array.isArray(choices) || choices.length !== n || !choices.every(prob) || !prob(none))
    return null;
  if (sure !== undefined && !prob(sure)) return null;
  return {
    choices: [...choices],
    none,
    ...(sure === undefined ? {} : { sure }),
    ...(isVoiceIcon(icon) ? { icon } : {}),
  };
}

/** Plays a confident choice, asks about doubtful ones, and drops the rest. */
export function gate({ choices, none, sure = 1, icon }: VoiceScores): VoiceDecision {
  const ranked = choices.map((p, i) => ({ p, i })).sort((a, b) => b.p - a.p || a.i - b.i);
  const options = ranked
    .filter((c) => c.p >= GATE.option)
    .slice(0, VOICE_LIMITS.options)
    .map((c) => c.i);
  const look = icon ? { icon } : {};
  const top = ranked[0];
  if (!top) return { kind: 'miss' };
  if (none > top.p)
    return none >= GATE.none || !options.length
      ? none >= GATE.aside
        ? { kind: 'miss', aside: true }
        : { kind: 'miss' }
      : { kind: 'ask', options, ...look };
  if (top.p >= GATE.go && sure >= GATE.sure) return { kind: 'go', pick: top.i, ...look };
  if (top.p >= GATE.ask || options.length > 1)
    return { kind: 'ask', options: options.length ? options : [top.i], ...look };
  return { kind: 'miss' };
}

/** A decider over a model at hand. */
export const deciderOf =
  (model: DecisionModel): Decider =>
  async (ask, signal) => {
    const scores = readScores(await model.score(ask, signal), ask.choices.length);
    if (!scores) throw new Error("The model's answer couldn't be read");
    return gate(scores);
  };

const clip = (v: unknown, max: number) =>
  typeof v === 'string'
    ? v
        .slice(0, max * 2)
        .replace(/[\p{Cc}\p{Cf}]+/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max)
    : '';

/** A described choice within `max` characters. Facts give way from the end before other names do. */
function fit(v: unknown, max: number) {
  const all = clip(v, 4000);
  if (all.length <= max) return all;
  const ALSO = 'also said: ';
  const at = all.lastIndexOf(`; ${ALSO}`);
  if (at < 0 || !all.endsWith(')')) return all.slice(0, max);
  const names = all.slice(at + 2 + ALSO.length, -1).split(', ');
  const room = Math.floor(max / 3);
  let also = names[0];
  for (const n of names.slice(1)) {
    if (ALSO.length + also.length + n.length + 2 > room) break;
    also += `, ${n}`;
  }
  const tail = `; ${ALSO}${also})`;
  const left = max - tail.length;
  if (left < max / 3) return all.slice(0, max);
  let head = all.slice(0, at);
  if (head.length > left) {
    const cut = head.lastIndexOf('; ', left);
    head = head.slice(0, cut > left / 2 ? cut : left).trimEnd();
  }
  return head + tail;
}

/** An ask within the limits, or null when it can't be one. Long text is cut. */
export function readAsk(v: unknown): VoiceAsk | null {
  if (typeof v !== 'object' || v === null) return null;
  const a = v as Record<string, unknown>;
  const L = VOICE_LIMITS;
  const heard = clip(a.heard, L.heard);
  if (!heard || !Array.isArray(a.choices) || !a.choices.length || a.choices.length > L.choices)
    return null;
  const each = Math.min(L.choice, Math.floor(L.total / a.choices.length));
  const choices = a.choices.map((c) => fit(c, each));
  if (choices.some((c) => !c)) return null;
  const rules = clip(a.rules, L.rules);
  const situation = clip(a.situation, L.situation);
  return {
    heard,
    game: clip(a.game, L.game),
    ...(rules ? { rules } : {}),
    ...(situation ? { situation } : {}),
    choices,
  };
}

/** The same ask as a command around the app, within `NAVIGATING`. Null with too many choices. */
export function appAsk({ heard, situation, choices }: VoiceAsk): VoiceAsk | null {
  const N = NAVIGATING;
  if (choices.length > N.choices) return null;
  const about = clip(situation, N.situation);
  return {
    heard,
    game: N.game,
    rules: N.rules,
    ...(about ? { situation: about } : {}),
    choices: choices.map((c) => fit(c, N.choice)),
    app: true,
  };
}

/** Checks a decision that came over the network. */
export function readDecision(v: unknown, n: number): VoiceDecision | null {
  if (typeof v !== 'object' || v === null) return null;
  const { kind, pick, options, icon, aside } = v as Record<string, unknown>;
  const at = (i: unknown): i is number =>
    Number.isInteger(i) && (i as number) >= 0 && (i as number) < n;
  const look = isVoiceIcon(icon) ? { icon } : {};
  if (kind === 'miss') return aside === true ? { kind, aside } : { kind };
  if (kind === 'go' && at(pick)) return { kind, pick, ...look };
  if (
    kind === 'ask' &&
    Array.isArray(options) &&
    options.length > 0 &&
    options.length <= VOICE_LIMITS.options &&
    options.every(at)
  )
    return { kind, options: [...new Set(options)], ...look };
  return null;
}

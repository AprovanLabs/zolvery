// Words handled without a model: fixed commands, answers to "Which one?",
// numbers and entries, and how choices are written.

/** One choice as a model reads it. */
export function describeChoice(c: {
  label: string;
  about?: readonly string[];
  derived?: readonly string[];
  aliases?: readonly string[];
}): string {
  const bits = [...new Set([...(c.about ?? []), ...(c.derived ?? [])])].filter(
    (b) => b && b !== c.label,
  );
  if (c.aliases?.length) bits.push(`also said: ${c.aliases.join(', ')}`);
  return bits.length ? `${c.label} (${bits.join('; ')})` : c.label;
}

/** Labels to show, telling apart those that read the same. */
export function distinctLabels(
  list: readonly { label: string; about?: readonly string[]; derived?: readonly string[] }[],
): string[] {
  const facts = (c: (typeof list)[number]) => [...(c.about ?? []), ...(c.derived ?? [])];
  const alike = new Map<string, number[]>();
  list.forEach((c, i) => {
    alike.set(c.label, [...(alike.get(c.label) ?? []), i]);
  });
  return list.map((c, i) => {
    const same = alike.get(c.label)!;
    if (same.length < 2) return c.label;
    const own = facts(c).find((f) => same.every((j) => j === i || !facts(list[j]).includes(f)));
    return `${c.label} (${own ?? same.indexOf(i) + 1})`;
  });
}

export const plainWords = (heard: string) =>
  heard
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^\p{L}\p{N}' ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export type FixedCommand = 'cancel' | 'confirm' | 'undo' | 'help' | 'pause';

const CANCEL = String.raw`cancel( that| it)?|stop|wait( a (sec|second|minute))?|no|nope|nah|never ?mind|hold on|hang on|scrap that|scratch that|forget (it|that)|don'?t( do (that|it))?|not that( one)?`;
const CONFIRM = String.raw`yes|yeah|yep|confirm|do it|go ahead|now|sounds good`;
const whole = (alts: string) =>
  new RegExp(String.raw`^(oh |uh |um |actually |okay |ok )?(${alts})( (${alts}))*$`);

const FIXED: [RegExp, FixedCommand][] = [
  [whole(CANCEL), 'cancel'],
  [whole(CONFIRM), 'confirm'],
  [/^(undo( that)?|take (that|it) back|go back)$/, 'undo'],
  [/^(what can i (say|do)|help|options|show (me )?(my )?(moves|options))$/, 'help'],
  [/^(stop listening|pause( listening)?|go to sleep|mute)$/, 'pause'],
];

/** A command that never needs a model. */
export function fixedCommand(heard: string): FixedCommand | null {
  const h = plainWords(heard);
  return FIXED.find(([r]) => r.test(h))?.[1] ?? null;
}

const NTH = ['(one|1|first|won)', '(two|2|second|too|to)', '(three|3|third)'];

/** Which of `n` numbered choices answers "Which one?", or -1. */
export function nthChoice(heard: string, n: number): number {
  const h = plainWords(heard);
  return NTH.slice(0, n).findIndex((w) =>
    new RegExp(
      `^((uh|um|okay|ok|let'?s (do|go with)|i'?ll take|take|go with|pick|choose) )?(the |number |option )?${w}( one)?( please)?$`,
    ).test(h),
  );
}

const PAST: Record<string, string> = {
  bring: 'brought',
  move: 'moved',
  enter: 'entered',
  capture: 'captured',
  land: 'landed',
  sow: 'sowed',
  play: 'played',
  draw: 'drew',
  bid: 'bid',
  call: 'called',
  order: 'ordered',
  discard: 'discarded',
  pass: 'passed',
  roll: 'rolled',
  reroll: 'rerolled',
  throw: 'threw',
  score: 'scored',
  bank: 'banked',
  keep: 'kept',
  take: 'took',
  jump: 'jumped',
  make: 'made',
  drop: 'dropped',
  castle: 'castled',
  lead: 'led',
  follow: 'followed',
  place: 'placed',
  put: 'put',
  pick: 'picked',
  choose: 'chose',
  swap: 'swapped',
  build: 'built',
  buy: 'bought',
  sell: 'sold',
  hit: 'hit',
  stand: 'stood',
  fold: 'folded',
  raise: 'raised',
  check: 'checked',
  bet: 'bet',
  hold: 'held',
  skip: 'skipped',
  go: 'went',
  give: 'gave',
  steal: 'stole',
  claim: 'claimed',
  select: 'selected',
  name: 'named',
  guess: 'guessed',
  clear: 'cleared',
  cross: 'crossed',
  flip: 'flipped',
  turn: 'turned',
  attack: 'attacked',
  block: 'blocked',
  trade: 'traded',
  end: 'ended',
  accept: 'accepted',
  decline: 'declined',
  challenge: 'challenged',
  continue: 'continued',
  undo: 'undid',
};

/** "Take 4" becomes "Took 4". Labels that start otherwise stay as they are. */
export function pastTense(label: string): string {
  const [verb, ...rest] = label.split(' ');
  const key = verb.toLowerCase();
  if (Object.hasOwn(PAST, key)) {
    const p = PAST[key];
    return [p[0].toUpperCase() + p.slice(1), ...rest]
      .join(' ')
      .replace(/ and (re)?roll\b/, ' and $1rolled');
  }
  const chess = /^(Pawn|Knight|Bishop|Rook|Queen|King) (to|takes) /.exec(label);
  return chess
    ? label.replace(chess[0], `${chess[1]} ${chess[2] === 'to' ? 'moved to' : 'took'} `)
    : label;
}

/** Whether a move gives up the game or wipes progress, so it always asks first. */
export const isFinal = (label: string) =>
  /\b(resign|forfeit|surrender|concede|give up|quit|abandon|start over|restart|reset)\b/i.test(
    label,
  );

const ONES =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' ',
  );
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');

/** Reads the number that starts at word `i`. */
function numberAt(w: string[], i: number): { n: number; end: number } | null {
  if (/^\d{1,9}$/.test(w[i] ?? '')) return { n: Number(w[i]), end: i + 1 };
  let total = 0;
  let part = 0;
  let j = i;
  let last = '';
  for (; j < w.length; j++) {
    const x = w[j];
    const one = ONES.indexOf(x);
    const ten = TENS.indexOf(x);
    if (one >= 0 && (!last || last === 'big' || (last === 'ten' && one > 0 && one < 10))) {
      part += one;
      last = 'one';
      if (one === 0) {
        j++;
        break;
      }
    } else if (ten >= 0 && (!last || last === 'big')) {
      part += (ten + 2) * 10;
      last = 'ten';
    } else if (x === 'hundred' && (last === 'one' || (j === i + 1 && w[i] === 'a'))) {
      part = (part || 1) * 100;
      last = 'big';
    } else if (x === 'thousand' && last && !total) {
      total = part * 1000;
      part = 0;
      last = 'big';
    } else if (x === 'a' && j === i && w[j + 1] === 'hundred') continue;
    else if (x === 'and' && last === 'big' && (ONES.includes(w[j + 1]) || TENS.includes(w[j + 1])))
      continue;
    else break;
  }
  return last ? { n: total + part, end: j } : null;
}

/** The last number said, in digits or words. */
export function spokenNumber(heard: string): number | null {
  const w = plainWords(heard.replace(/(\d),(\d{3})/g, '$1$2')).split(' ');
  let found: number | null = null;
  for (let i = 0; i < w.length; ) {
    const r = numberAt(w, i);
    if (r) found = r.n;
    i = r ? r.end : i + 1;
  }
  return found;
}

const SOUNDS: Record<string, string> = {
  oh: '0',
  o: '0',
  won: '1',
  too: '2',
  to: '2',
  for: '4',
  ate: '8',
};

/** Words that may lead into an entry. */
const LEAD =
  /^(?:(?:i think it's|i think|um|uh|ok|okay|please|i'll|i will|i|let's|lets|my|the|is|it|it's|try|guess|enter|type|spell|play|say|word|code|answer|number|go with|how about|what about)\s+)+/;

/**
 * What was said as keys to press, or null when it doesn't fit. Digits may be
 * said one by one or together, and letters spelled out or as a word.
 */
export function spokenEntry(
  heard: string,
  { keys, min, max, once }: { keys: readonly string[]; min: number; max: number; once?: boolean },
): string[] | null {
  const byName = new Map(keys.map((k) => [k.toLowerCase(), k]));
  const fits = (list: (string | undefined)[]) =>
    list.length >= min &&
    list.length <= max &&
    list.every((k) => k !== undefined) &&
    (!once || new Set(list).size === list.length)
      ? (list as string[])
      : null;
  const all = plainWords(heard);
  const w = all.split(' ').filter(Boolean);
  if (!w.length) return null;

  if (keys.every((k) => /^\d$/.test(k))) {
    const out: string[] = [];
    let began = false;
    for (let i = 0; i < w.length; i++) {
      const x = w[i];
      const digit = /^\d+$/.test(x)
        ? x
        : ONES.indexOf(x) >= 0 && ONES.indexOf(x) < 10
          ? `${ONES.indexOf(x)}`
          : null;
      const sound = SOUNDS[x];
      if (digit) {
        out.push(...digit);
        began = true;
      } else if (
        sound &&
        (began || (w[i + 1] && (/^\d/.test(w[i + 1]) || ONES.includes(w[i + 1]))))
      ) {
        out.push(sound);
        began = true;
      } else if (began) {
        if (x === 'please') break;
        return null;
      } else if (numberAt(w, i)) return null;
    }
    return fits(out.map((d) => byName.get(d)));
  }

  const rest = all.replace(LEAD, '').replace(/ please$/, '');
  const tries = rest && rest !== all ? [rest, all] : [all];
  for (const t of tries) {
    const parts = t.split(' ');
    const named = fits(parts.map((p) => byName.get(p)));
    if (named) return named;
    if (parts.every((p) => p.length === 1) || parts.length === 1) {
      const spelled = fits([...parts.join('')].map((c) => byName.get(c)));
      if (spelled) return spelled;
    }
  }
  return null;
}

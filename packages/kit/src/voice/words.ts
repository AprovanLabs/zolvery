// Words handled without a model: fixed commands, answers to "Which one?",
// numbers and entries, and how choices are written.

const bare = (t: string) =>
  t
    .toLowerCase()
    .replace(/[.!?…]+$/, '')
    .trim();

/** Facts without repeats, whatever their case or ending. */
function once(list: readonly string[], label = '') {
  const seen = new Set([bare(label)]);
  return list.flatMap((b) => {
    const k = bare(b ?? '');
    if (!k || seen.has(k)) return [];
    seen.add(k);
    return [singular(b)];
  });
}

/** Sentences one after another, each said once. */
export function joinOnce(parts: readonly string[]): string {
  const all = parts.flatMap((p) => p.split(/(?<=[.!?])\s+/)).filter(Boolean);
  return once(all)
    .map((t) => (/[.!?…]["'”’)]?$/.test(t) ? t : `${t}.`))
    .join(' ');
}

const ODD: Record<string, string> = {
  dice: 'die',
  lives: 'life',
  leaves: 'leaf',
  halves: 'half',
  wolves: 'wolf',
  mangoes: 'mango',
};
const COUNTED = new Set(
  `points pips choices cards stones pieces tiles moves steps turns tries guesses hints rolls
  rounds tricks dice lives spaces squares stars coins gems chips discs pawns soldiers prisoners
  marbles balls boxes eggs flags hits jumps kites roads sets ships strokes territories things
  trees drops minutes seconds hours days words letters misses chances matches pairs melds crops
  seeds flowers mushrooms tents bridges plots strips mines goats tigers wolves leaves halves
  mangoes boats sails stops laps lines paths ways options spots places cells rows columns
  blocks towers walls keys tokens votes wins losses games hands players opponents`.split(/\s+/),
);
const oneOf = (w: string) =>
  ODD[w] ??
  (/ies$/.test(w)
    ? `${w.slice(0, -3)}y`
    : /(ss|x|ch|sh)es$/.test(w)
      ? w.slice(0, -2)
      : w.slice(0, -1));
const ONE =
  /(^|[^\w.,:/+#−-])1 ((?:more|fewer|extra|free|open|safe|empty|hidden|other|later|remaining|bonus) )?([a-z]+)\b/g;
/** Words before a number that name something, as in "pile 1 points left". */
const NAMES =
  /\b(row|column|pile|lane|stack|stop|round|hand|turn|player|bot|square|space|move|goat|stone|team|seat|scale|pit|station|spot|line|number|level)\s*$/i;

/** "takes back 1 points" becomes "takes back 1 point". */
export const singular = (text: string) =>
  text.replace(ONE, (all, pre: string, adj: string | undefined, w: string, at: number) =>
    COUNTED.has(w) && !NAMES.test(text.slice(0, at + pre.length))
      ? `${pre}1 ${adj ?? ''}${oneOf(w)}`
      : all,
  );

/** One choice as a model reads it. */
export function describeChoice(c: {
  label: string;
  about?: readonly string[];
  derived?: readonly string[];
  aliases?: readonly string[];
}): string {
  const bits = once([...(c.about ?? []), ...(c.derived ?? [])], c.label);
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

const list = (t: string) => t.trim().split(/\s+/);

const REGULAR = list(`
abandon accept accuse add advance agree allow answer arrange ask attack bank believe block
bluff bump call capture castle challenge change chase check chop claim clear climb close
collect complete concede confirm connect continue count cover cross declare decline defend
delete deliver deploy destroy discard divide double doubt drag drop earn end enter erase
escape exchange explore extend fetch fill finish fire flag flip flow fold follow forfeit
gather grab guess hand harvest heal help hop increase inspect join jump kick knock land lift
link load look mark merge move multiply name nudge occupy offer open order pair pass pave peek
pick pitch place plant play pour press promote protect pull purchase push raise reach receive
recruit refuse scroll reject release remove replace reroll rescue reserve resign restart retire
return reveal reverse roll rotate sacrifice sail save score scratch search seize select share
shift shuffle skip smash snip solve sort sow spell stake start stay steer step stop subtract
seat surrender surround swap switch tackle tap toss touch trace trade trap trust turn uncover
unlock upgrade use visit vote wager wait walk wander watch submit`);
const DOUBLED = new Set(
  list('chop drag drop flag flip grab hop skip snip step stop submit swap tap trap'),
);
const inflect = (v: string) =>
  DOUBLED.has(v)
    ? `${v}${v.at(-1)}ed`
    : v.endsWith('e')
      ? `${v}d`
      : /[^aeiou]y$/.test(v)
        ? `${v.slice(0, -1)}ied`
        : `${v}ed`;
const PAST = new Map<string, string>([
  ...REGULAR.map((v): [string, string] => [v, inflect(v)]),
  ...list(`
begin:began bet:bet bid:bid blow:blew break:broke bring:brought build:built buy:bought
catch:caught choose:chose cut:cut deal:dealt dig:dug draw:drew eat:ate feed:fed find:found
fly:flew get:got give:gave go:went grow:grew hide:hid hit:hit hold:held keep:kept lay:laid
lead:led leave:left lend:lent let:let lose:lost make:made meet:met pay:paid put:put quit:quit
read:read redo:redid reset:reset rewind:rewound ride:rode run:ran sell:sold send:sent set:set
shake:shook shoot:shot shut:shut sink:sank sit:sat slide:slid spend:spent spin:spun
split:split spread:spread stand:stood steal:stole strike:struck sweep:swept
take:took teach:taught tell:told throw:threw undo:undid weave:wove win:won withdraw:withdrew
write:wrote`).map((x) => x.split(':') as [string, string]),
]);

/** "Take 4" becomes "Took 4". Labels that start otherwise stay as they are. */
export function pastTense(label: string): string {
  const [verb, ...rest] = label.split(' ');
  const p = PAST.get(verb.toLowerCase());
  if (p)
    return [p[0].toUpperCase() + p.slice(1), ...rest]
      .join(' ')
      .replace(/ and (re)?roll\b/, ' and $1rolled')
      .replace(/ and bank\b/, ' and banked');
  const chess = /^(Pawn|Knight|Bishop|Rook|Queen|King) (to|takes) /.exec(label);
  return chess
    ? label.replace(chess[0], `${chess[1]} ${chess[2] === 'to' ? 'moved to' : 'took'} `)
    : label;
}

const ONES =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' ',
  );
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');

/** Reads the number that starts at word `i`. */
export function numberAt(w: readonly string[], i: number): { n: number; end: number } | null {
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
    } else if (x === 'thousand' && ((last && !total) || (j === i + 1 && w[i] === 'a'))) {
      total = (part || 1) * 1000;
      part = 0;
      last = 'big';
    } else if (x === 'a' && j === i && (w[j + 1] === 'hundred' || w[j + 1] === 'thousand'))
      continue;
    else if (x === 'and' && last === 'big' && (ONES.includes(w[j + 1]) || TENS.includes(w[j + 1])))
      continue;
    else break;
  }
  return last ? { n: total + part, end: j } : null;
}

const NTHS =
  'first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth'.split(
    ' ',
  );

/** The place in order that one word names, such as 3 for "third" or "3rd". */
export function ordinalOf(w: string | undefined): number | null {
  if (!w) return null;
  const d = /^(\d{1,3})(st|nd|rd|th)$/.exec(w);
  if (d) return Number(d[1]);
  const i = NTHS.indexOf(w);
  return i < 0 ? null : i + 1;
}

/** Words with every number written in digits. */
export function inDigits(text: string): string[] {
  const w = plainWords(text).split(' ').filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < w.length; ) {
    const r = numberAt(w, i);
    const nth = r ? null : ordinalOf(w[i]);
    out.push(r ? `${r.n}` : nth !== null ? `${nth}` : w[i]);
    i = r ? r.end : i + 1;
  }
  return out;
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

export const SOUNDS: Record<string, string> = {
  oh: '0',
  o: '0',
  won: '1',
  too: '2',
  to: '2',
  for: '4',
  ate: '8',
};

/** Words that may lead into an entry. */
const LEAD = new RegExp(
  `^(?:(?:${[
    "i'?m|i am|i'?ll|i will|i'?d|i would|i|we|let'?s|let me",
    'think|thinking|thought|believe|reckon|suppose|feel like|going with|gonna say|going to say',
    'want to|wanna|would like to|like to|bet|claim|make|use|submit|put|put in|put down',
    'um+|uh+|er|erm|hmm+|oh|ah|well|so|ok|okay|alright|please|just|maybe|perhaps|probably',
    "my|the|is|it|it'?s|was|be|must be|could be|might be|should be|could it be|can it be",
    'try|guess|enter|type|spell|play|say|word|code|answer|number|final answer',
    'go with|go for|how about|what about',
  ].join('|')})\\s+)+`,
);
/** Words that may follow an entry. */
const TRAIL = new RegExp(
  `(?:\\s+(?:${[
    'please|thanks|thank you|maybe|perhaps|probably|possibly|i think|i guess|i believe',
    "i suppose|i reckon|i hope|i'?d say|i would say|i'?m guessing|i feel like|or something",
    'is my (final )?(answer|guess|word)|for my (answer|guess)|final answer|right',
  ].join('|')}))+$`,
);
/** More that may follow a number. */
const AFTER_NUMBER = new RegExp(
  `^(?:(?:${[
    'or so|or thereabouts|ish|give or take|roughly|approximately|about that|around there',
    "somewhere around there|something like that|or something like that|i'?m not sure|not sure",
    'ad|a d|ce|c e',
  ].join('|')})(?: |$))+$`,
);
const STALL = /^(wait|hold on|hang on|give me|gimme|let me think|one sec)\b/;

const untrail = (t: string) => t.replace(TRAIL, '');

/** A year said in two halves, such as "nineteen ninety four" or "twenty oh five". */
function yearAt(w: string[], i: number): { n: number; end: number } | null {
  const a = numberAt(w, i);
  if (!a || a.n < 10 || a.n > 99 || /^\d/.test(w[i])) return null;
  if (w[a.end] === 'oh' || w[a.end] === 'o') {
    const d = ONES.indexOf(w[a.end + 1]);
    return d > 0 && d < 10 ? { n: a.n * 100 + d, end: a.end + 2 } : null;
  }
  const b = numberAt(w, a.end);
  return b && b.n >= 10 && b.n <= 99 && !/^\d/.test(w[a.end])
    ? { n: a.n * 100 + b.n, end: b.end }
    : null;
}

/**
 * What was said as keys to press, or null when it doesn't fit. Digits may be
 * said one by one or together, and letters spelled out or as a word. With
 * `once`, each key in `keys` serves one time.
 */
export function spokenEntry(
  heard: string,
  { keys, min, max, once }: { keys: readonly string[]; min: number; max: number; once?: boolean },
): string[] | null {
  const byName = new Map(keys.map((k) => [k.toLowerCase(), k]));
  const have = new Map<string, number>();
  for (const k of keys) have.set(k, (have.get(k) ?? 0) + 1);
  const enough = (l: string[]) =>
    l.every((k, i) => l.slice(0, i).filter((x) => x === k).length < have.get(k)!);
  const fits = (l: (string | undefined)[]) =>
    l.length >= min &&
    l.length <= max &&
    l.every((k) => k !== undefined) &&
    (!once || enough(l as string[]))
      ? (l as string[])
      : null;
  const all = plainWords(heard);
  const w = all.split(' ').filter(Boolean);
  if (!w.length) return null;

  if (keys.every((k) => /^\d$/.test(k))) {
    if (STALL.test(all)) return null;
    const out: string[] = [];
    for (let i = 0; i < w.length; i++) {
      const x = w[i];
      const one = ONES.indexOf(x);
      const digit = /^\d+$/.test(x) ? x : one >= 0 && one < 10 ? `${one}` : null;
      const sound = SOUNDS[x];
      const whole = !out.length && !/^\d/.test(x) ? numberAt(w, i) : null;
      if (whole && whole.n >= 10) {
        const r = yearAt(w, i) ?? whole;
        out.push(...`${r.n}`);
        i = r.end - 1;
      } else if (digit) out.push(...digit);
      else if (
        sound &&
        (out.length || (w[i + 1] && (/^\d/.test(w[i + 1]) || ONES.includes(w[i + 1]))))
      )
        out.push(sound);
      else if (out.length) {
        const rest = untrail(` ${w.slice(i).join(' ')}`).trim();
        if (!rest || AFTER_NUMBER.test(rest)) break;
        const more = w
          .slice(i)
          .join(' ')
          .replace(/^(or so|ish|roughly|approximately|ad|ce) /, '');
        if (more !== w.slice(i).join(' ') && !untrail(` ${more}`).trim()) break;
        return null;
      }
    }
    return fits(out.map((d) => byName.get(d)));
  }

  const led = all.replace(LEAD, '');
  const tries = [...new Set([untrail(led), led, untrail(all), all])].filter(Boolean);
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

// Keeps players' names from being repeated in the body of a game.

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A pattern matching any of `names` as a whole, longest first. */
function anyOf(names: readonly string[]) {
  const list = [...new Set(names)].filter((n) => n.trim().length > 0);
  if (!list.length) return null;
  list.sort((a, b) => b.length - a.length);
  return `(?:${list.map(esc).join('|')})`;
}

const BEFORE = '(?<![\\p{L}\\p{N}_])';
const AFTER = '(?![\\p{L}\\p{N}_])';

/** How often each name appears in `text`. Longer names claim their words first. */
export function countNames(text: string, names: readonly string[]): Map<string, number> {
  const out = new Map<string, number>();
  const any = anyOf(names);
  if (!any) return out;
  for (const m of text.matchAll(new RegExp(`${BEFORE}${any}${AFTER}`, 'gu')))
    out.set(m[0], (out.get(m[0]) ?? 0) + 1);
  return out;
}

/** Sentences of a line, each with the space after it. */
export const sentences = (text: string) =>
  text.match(/.*?(?:[.!?…]+["”’)]*(?:\s+|$)|$)/gs)!.filter(Boolean);

const DOTS = '(…|\\.\\.\\.)';
/** Verbs a waiting line may use in the present. */
const NOW: Record<string, string> = {
  leads: 'leading',
  plays: 'playing',
  moves: 'moving',
  thinks: 'thinking',
  'goes again': 'going again',
  'plays again': 'playing again',
};

export interface Wait {
  /** The names the line waits for. */
  names: string[];
  /** The same without them. */
  text: string;
}

/** Reads a sentence such as "Ada is playing…" or "Waiting for Ada and Bo…". */
export function readWait(sentence: string, names: readonly string[]): Wait | null {
  const any = anyOf(names);
  if (!any) return null;
  const s = sentence.trim();
  const doing = new RegExp(`^(${any}) is ([a-z]+ing(?: [^.!?…]{1,40})?)${DOTS}$`, 'u').exec(s);
  if (doing) {
    const what = doing[2] === 'playing' ? 'waiting' : doing[2];
    return { names: [doing[1]], text: `${cap(what)}…` };
  }
  const now = new RegExp(`^(${any}) (${Object.keys(NOW).join('|')})${DOTS}$`, 'u').exec(s);
  if (now) {
    const what = NOW[now[2]];
    return { names: [now[1]], text: `${cap(what === 'playing' ? 'waiting' : what)}…` };
  }
  const list = `${any}(?:(?:, and |, | and | & )${any})*`;
  const waits = new RegExp(
    `^Waiting (?:for|on) (${list})(?: to ([a-z ]{2,30}))?${DOTS}$`,
    'u',
  ).exec(s);
  if (waits) {
    const who = [...countNames(waits[1], names).keys()];
    return { names: who, text: who.length > 1 ? 'Waiting for the others…' : 'Waiting…' };
  }
  return null;
}

/** The names a line waits for in its last sentence. */
export function awaited(text: string, names: readonly string[]): string[] {
  const all = sentences(text.trim());
  return (all.length && readWait(all[all.length - 1], names)?.names) || [];
}

/** Words that follow a name without being its verb. */
const NOT_VERB = /^(and|or|nor|but|with|too|also|again|then|now|only|of|in|on|at|to|from|for)\b/;

/**
 * Says each name once in a line. "Ada took 8. Ada wins 4." becomes "Ada took
 * 8 and wins 4.", and "Ada's" after a sentence about Ada becomes "Their".
 */
export function onceEach(text: string, names: readonly string[]): string {
  const any = anyOf(names);
  if (!any || !countNames(text, names).size) return text;
  const lead = new RegExp(`^(${any}) ([a-z].*)$`, 'su');
  const owns = new RegExp(`^(${any})['’]s (.*)$`, 'su');
  const out: string[] = [];
  let about: string | null = null;
  let before: string[] = [];
  for (const part of sentences(text)) {
    const body = part.trimEnd();
    const gap = part.slice(body.length);
    const m = lead.exec(body);
    const o = owns.exec(body);
    const prev = out[out.length - 1];
    if (
      m &&
      prev &&
      about === m[1] &&
      /[^.]\.\s+$/.test(prev) &&
      !NOT_VERB.test(m[2]) &&
      !/[,;:—]/.test(prev) &&
      (!/[?…]$/.test(body) || !!readWait(body, names))
    ) {
      out[out.length - 1] = `${prev.trimEnd().slice(0, -1)} and ${m[2]}${gap}`;
      before = [...new Set([...before, ...countNames(m[2], names).keys()])];
      continue;
    }
    if (o && before.length === 1 && before[0] === o[1] && !/^turn\b/.test(o[2])) {
      out.push(`Their ${o[2]}${gap}`);
      about = null;
      continue;
    }
    out.push(part);
    about = m && !NOT_VERB.test(m[2]) ? m[1] : null;
    before = [...countNames(body, names).keys()];
  }
  return out.join('');
}

/**
 * A status line without names that the seats above already tell. `shown`
 * says whether the seats make plain that play waits for these names.
 */
export function spareNames(
  text: string,
  names: readonly string[],
  shown?: (who: string[]) => boolean,
): string {
  let line = text;
  if (shown) {
    const all = sentences(text);
    const last = all[all.length - 1];
    const wait = last && readWait(last, names);
    if (wait && shown(wait.names)) {
      all[all.length - 1] = wait.text;
      line = all.join('');
    }
  }
  return onceEach(line, names);
}

/**
 * What is left of a tag's words once its name is taken out: "" for the name
 * alone, "+8" for "Ada +8", "Crib" for "Ada's crib". Null when the words
 * don't begin with the name.
 */
export function besideName(text: string, names: readonly string[]): string | null {
  const t = text.trim();
  const any = anyOf(names);
  if (!any) return null;
  const m = new RegExp(`^${any}(?:(['’]s)|[:,])?(?: (.*))?$`, 'su').exec(t);
  if (!m) return null;
  const rest = (m[2] ?? '').trim();
  return m[1] ? cap(rest) : rest;
}

/** Mentions of one name outside the seats that are worth reporting. */
export const OFTEN_NAMED = 2;

/** What to tell a maker when the body of a game repeats a name the seats show. */
export function judgeNames(text: string, names: readonly string[]): string | null {
  const usable = names.filter((n) => n.trim().length > 1 && n !== 'You');
  const worst = [...countNames(text, usable)].sort((a, b) => b[1] - a[1])[0];
  if (!worst || worst[1] < OFTEN_NAMED) return null;
  return `"${worst[0].slice(0, 30)}" is named ${worst[1]} times outside Seats. Name players once and use SeatTag elsewhere.`;
}

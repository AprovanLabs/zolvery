// Reads spoken words, letters, and routes for the `path` area.
import {
  fixedCommand,
  meantAnswer,
  numberAt,
  placesIn,
  plainWords,
  SOUNDS,
  spokenLetter,
  spokenText,
} from 'zolvery/voice';
import { alike, spelledOut } from './path-sounds';

export type Side = 'up' | 'down' | 'left' | 'right';
export type Where = {
  row?: number;
  col?: number;
  way?: 'across' | 'down';
  side?: Side;
  through?: string;
};
export type WordSaid = { words: string[]; sure?: true; loose?: true; where?: Where };
export type Leg = { go: Side; n: number } | { to: number } | { back: number };
export type RouteSaid = {
  pair?: number;
  side?: Side;
  from?: number;
  legs: Leg[];
  join?: true;
  erase?: true;
};

export interface WordData {
  is: 'word';
  min: number;
  max: number;
  verbs?: string[];
  rows?: number;
  cols?: number;
  takes?: ('way' | 'side' | 'through')[];
  on?: string[];
  sides?: Record<string, Side>;
  held?: string;
}
export interface LettersData {
  is: 'letters';
  rack: string;
  verbs: string[];
}
export interface RouteData {
  is: 'route';
  rows: number;
  cols: number;
  starts: number[][];
  going?: number;
}
export type PathData = WordData | LettersData | RouteData;

const set = (t: string) => new Set(t.trim().split(/\s+/));
const tokens = (t: string) => plainWords(t).split(' ').filter(Boolean);
const own = <T>(o: Record<string, T> | undefined, k: string): T | undefined =>
  o && Object.hasOwn(o, k) ? o[k] : undefined;

/** What an answer's `data` holds, when it is one of ours. */
export function dataOf(d: unknown): PathData | null {
  const o = d as Record<string, unknown> | null;
  if (!o || typeof o !== 'object') return null;
  if (o.is === 'word' && typeof o.min === 'number' && typeof o.max === 'number')
    return o as unknown as WordData;
  if (o.is === 'letters' && typeof o.rack === 'string' && Array.isArray(o.verbs))
    return o as unknown as LettersData;
  if (o.is === 'route' && typeof o.cols === 'number' && Array.isArray(o.starts))
    return o as unknown as RouteData;
  return null;
}

const POLITE =
  /^(?:(?:um+|uh+|er|erm|hmm+|oh|ah|well|so|ok|okay|alright|please|just|maybe|and|now then|i'?ll|i will|i'?d like to|i would like to|i want to|i wanna|i'?m going to|i'?m gonna|let'?s|let me|can you|could you|can i|we'?ll)\s+)+/;
const TRAIL = /(?:\s+(?:please|thanks|thank you|i think|i guess))+$/;
const strip = (t: string) => t.replace(POLITE, '').replace(TRAIL, '');

/** Verbs that introduce a word on purpose. */
const LEAD =
  /^(?:(?:try|guess|enter|type|spell(?: out)?|play|put(?: down)?|use|make|submit|choose|pick|find|found|i found|i see|go with|going with|how about|what about|say)(?: (?:the|a))?(?: word)?|(?:my |the )?(?:word|answer)(?: is)?)\s+/;

/** Words said alone that ask for something else. "Spell clear" still enters them. */
const ASIDE = set(`hint hints clue clues tip reveal solve pass skip next continue quit concede
surrender forfeit resign undo redo reset restart clear erase wipe shuffle repeat swap trade
exchange options help cancel confirm stop pause mute status score scores rules again back
finish done submit enter what why how who huh hmm umm okay yeah yep nope thanks thank sorry
hello hey bye wow whoa oops cool nice great really sure pardon maybe wait hold nothing never
stuck check show wrong dunno idk whatever awesome perfect excellent amazing damn gosh jeez`);

const isLetters = (w: string) => /^[a-z]+$/.test(w);

/** The letter one token names, or null. */
const letterOf = (w: string | undefined) => (w ? spokenLetter(w) : null);

/** Letters spelled one by one, or ''. `loose` also takes names such as "bee". */
function spelled(w: string[], loose = false): string {
  let out = '';
  for (let i = 0; i < w.length; i++) {
    const x = w[i];
    if (x === 'double' && (w[i + 1] === 'you' || w[i + 1] === 'u')) {
      out += 'w';
      i++;
      continue;
    }
    if (x === 'double' && /^[a-z]$/.test(w[i + 1] ?? '')) {
      out += w[i + 1] + w[i + 1];
      i++;
      continue;
    }
    const l = /^[a-z]$/.test(x) ? x : loose ? letterOf(x) : null;
    if (!l) return '';
    out += l;
    // "b as in bravo"
    if (w[i + 1] === 'as' && w[i + 2] === 'in' && w[i + 3]) i += 3;
    else if (w[i + 1] === 'for' && w[i + 2]?.[0] === l && w[i + 2].length > 2) i += 2;
  }
  return out;
}

const WAYS: Record<string, 'across' | 'down'> = {
  across: 'across',
  horizontal: 'across',
  horizontally: 'across',
  sideways: 'across',
  down: 'down',
  downward: 'down',
  downwards: 'down',
  vertical: 'down',
  vertically: 'down',
};
const SIDES: Record<string, Side> = {
  up: 'up',
  upward: 'up',
  upwards: 'up',
  top: 'up',
  upper: 'up',
  above: 'up',
  north: 'up',
  highest: 'up',
  higher: 'up',
  down: 'down',
  downward: 'down',
  downwards: 'down',
  bottom: 'down',
  lower: 'down',
  below: 'down',
  south: 'down',
  lowest: 'down',
  left: 'left',
  leftmost: 'left',
  west: 'left',
  right: 'right',
  rightmost: 'right',
  east: 'right',
};
const THROUGH = set('through thru across over crossing cross on off from using with via');
const FILL = set(`at in on to into onto from the a an going goes go landing land lands
ending end ends starting start starts beginning begin begins that which it is one way
direction line square cell spot tile letter and of towards toward
place placed put putting lay laid running runs run reading reads side hand most furthest
farthest far`);

/** Splits places out of speech, keeping their position as a marker. */
const MARK = 'zzplace';
const AXIS_GAP =
  /^(and|of|in|the|at|number|r|c|row|roe|rho|rowe|roh|col|column|collumn|collum|colin|colon)$/;
function marked(text: string) {
  // Each place is read on its own, so that its position among the words is kept.
  const w = tokens(text.replace(/\br(\d{1,2})\s*c(\d{1,2})\b/gi, 'row $1 column $2'));
  const out: string[] = [];
  const found: { row?: number; col?: number }[] = [];
  for (let i = 0; i < w.length; ) {
    let took = 0;
    if (
      /^(?:(?:r|c|row|roe|rho|rowe|roh|col|column|collumn|collum|colin|colon|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth)$|\d+(?:st|nd|rd|th)$)/.test(
        w[i],
      )
    ) {
      // The shortest window that holds a whole place, else a lone axis.
      let lone: { row?: number; col?: number; n: number } | null = null;
      for (let n = 2; n <= 8 && i + n <= w.length; n++) {
        const p = placesIn(w.slice(i, i + n).join(' '));
        if (p.rest.length) {
          // "row 1 and column" may still become a whole place.
          if (p.lead || (lone && !p.rest.every((x) => AXIS_GAP.test(x)))) break;
          continue;
        }
        if (p.places.length === 1 && !p.rows.length && !p.cols.length) {
          found.push(p.places[0]);
          took = n;
          break;
        }
        if (!lone && p.rows.length + p.cols.length === 1)
          lone = p.rows.length ? { row: p.rows[0], n } : { col: p.cols[0], n };
        else if (lone) break;
      }
      if (!took && lone) {
        const { n, ...axis } = lone;
        found.push(axis);
        took = n;
      }
    }
    if (took) {
      out.push(`${MARK}${found.length - 1}`);
      i += took;
    } else out.push(w[i++]);
  }
  const at = (x: string | undefined) =>
    x?.startsWith(MARK) ? found[+x.slice(MARK.length)] : undefined;
  return { w: out, at };
}

/** Reads where a word goes from the words around it. Null when they say something else. */
function readWhere(
  w: string[],
  at: (x: string) => { row?: number; col?: number } | undefined,
  d: WordData,
): Where | null {
  const takes = d.takes ?? [];
  const out: Where = {};
  for (let i = 0; i < w.length; i++) {
    const x = w[i];
    const p = at(x);
    if (p) {
      if ((p.row && out.row) || (p.col && out.col)) return null;
      Object.assign(out, p);
      continue;
    }
    if (takes.includes('through') && THROUGH.has(x)) {
      let j = i + 1;
      while (['the', 'word', 'of'].includes(w[j])) j++;
      const name = [w[j], ...alike(w[j] ?? '')].find((y) => y && d.on?.includes(y));
      if (name) {
        out.through = name;
        i = j;
        continue;
      }
    }
    const way = takes.includes('way') ? own(WAYS, x) : undefined;
    if (way) {
      out.way = way;
      continue;
    }
    const side = takes.includes('side') ? (own(d.sides, x) ?? own(SIDES, x)) : undefined;
    if (side) {
      out.side = side;
      continue;
    }
    if (!FILL.has(x)) return null;
  }
  return Object.keys(out).length ? out : null;
}

/** The words a few tokens could be. */
function candidates(w: string[], d: WordData, sure: boolean): string[] {
  if (!w.length) return [];
  const fits = (x: string) => isLetters(x) && x.length >= d.min && x.length <= d.max;
  let first: string;
  if (w.length === 1) first = spelledOut(w[0]);
  else {
    first = spelled(w, sure);
    // "sun flower"
    if (!first && w.length === 2 && w.every(isLetters)) {
      const joined = w.join('');
      if (!fits(joined)) return [];
      return [joined];
    }
    if (!first) return [];
  }
  if (!isLetters(first)) return [];
  const rest = w.length === 1 ? alike(first).filter(fits) : [];
  if (!fits(first) && !sure) return rest.slice(0, 5);
  return [first, ...rest].slice(0, 6);
}

/**
 * The word `heard` gives, or null. `taken` holds words that name other moves.
 * `asked` is true once the player opened the answer.
 */
export function readWord(
  heard: string,
  d: WordData,
  asked = false,
  taken: ReadonlySet<string> = new Set(),
): WordSaid | null {
  const all = plainWords(heard);
  if (!all) return null;
  let t = strip(all);
  let sure = asked;
  if (meantAnswer(t)) {
    const rest = plainWords(spokenText(t));
    if (rest && rest !== t) {
      t = rest;
      sure = true;
    }
  }
  const own = d.verbs?.length
    ? new RegExp(`^(?:${d.verbs.join('|')})(?: (?:with|using|the|a))*(?: word)?\\s+`)
    : null;
  for (const re of [own, LEAD]) {
    if (re?.test(t)) {
      t = t.replace(re, '');
      sure = true;
      break;
    }
  }
  t = t.replace(/^(?:the word|my word is)\s+/, '');

  let w = t.split(' ').filter(Boolean);
  let where: Where | undefined;
  if (d.cols && w.length) {
    const m = marked(t);
    if (d.held && !sure) {
      const only = readWhere(m.w, m.at, d);
      if (only) return { words: [], sure: true, where: only };
    }
    if (m.w.length > 1) {
      // The word comes first, or after the place: "in row 3 play stone".
      let k = 1;
      if (m.w[0].length === 1) while (m.w[k]?.length === 1) k++;
      const after = k < m.w.length ? readWhere(m.w.slice(k), m.at, d) : null;
      if (after) {
        where = after;
        w = m.w.slice(0, k);
      } else {
        const z = m.w.length - 1;
        const before = readWhere(
          m.w
            .slice(0, z)
            .filter(
              (x) => !['play', 'put', 'place', 'spell', 'lay'].includes(x) && !d.verbs?.includes(x),
            ),
          m.at,
          d,
        );
        if (before && (before.row || before.col)) {
          where = before;
          w = m.w.slice(z);
        }
      }
    }
  }
  const words = candidates(w, d, sure || !!where);
  if (!words.length) return null;
  const compound = w.length === 2 && w[0].length > 1 && !spelled(w, sure);
  if (!sure && !where) {
    const x = words[0];
    if (w.length === 1 && (spelledOut(w[0]).length < 3 || fixedCommand(w[0]) || ASIDE.has(w[0])))
      return null;
    if (w.length === 1 && (ASIDE.has(x) || taken.has(x) || ASIDE.has(all))) return null;
    if (compound && w.some((y) => ASIDE.has(y) || taken.has(y))) return null;
  }
  return {
    words,
    ...(sure ? { sure: true as const } : {}),
    ...(compound && !sure && !where ? { loose: true as const } : {}),
    ...(where ? { where } : {}),
  };
}

/** Letters of a rack named after a verb such as "swap". */
export function readLetters(heard: string, d: LettersData, asked = false): string | null {
  let t = strip(plainWords(heard));
  const re = new RegExp(`^(?:${d.verbs.join('|')})\\b(?: out| in)?\\s*`);
  if (re.test(t) && t.length > t.match(re)![0].length) t = t.replace(re, '');
  else if (!asked) return null;
  t = t.replace(/\s+(?:for (?:new|other|fresh|different)(?: ones| letters| tiles)?|out|away)$/, '');
  if (
    /^(?:all|everything|every (?:one|letter|tile)|them all|all of them|(?:all )?(?:of )?(?:my |the |these )?(?:letters|tiles|hand|rack)|(?:my |the )?(?:whole|entire) (?:hand|rack)|all (?:my |the |of my )?(?:letters|tiles))$/.test(
      t,
    )
  )
    return /^(?:my |the |these )?(?:letters|tiles)$/.test(t) ? null : d.rack;
  const w = t
    .replace(/^(?:the |my |these )?(?:letters? |tiles? )?/, '')
    .split(' ')
    .filter(
      (x) => x && !['and', 'the', 'letter', 'letters', 'tile', 'tiles', 'both', 'my'].includes(x),
    );
  const out: string[] = [];
  for (let i = 0; i < w.length; i++) {
    const x = w[i];
    const n = numberAt(w, i);
    if (n && n.n >= 2 && n.n <= 8 && w[n.end]) {
      const y = w[n.end].replace(/'?s$/, '');
      const l = letterOf(y);
      if (!l) return null;
      out.push(l.repeat(n.n));
      i = n.end;
      continue;
    }
    if (x === 'double' && w[i + 1] === 'you') {
      out.push('w');
      i++;
      continue;
    }
    const l = letterOf(x) ?? (/^[a-z]'s$/.test(x) ? x[0] : null);
    if (l) {
      out.push(l);
      if (w[i + 1] === 'as' && w[i + 2] === 'in' && w[i + 3]) i += 3;
      continue;
    }
    // Run-together letters such as "kvw".
    if (w.length === 1 && isLetters(x) && x.length <= d.rack.length && !/[aeiou]/.test(x)) return x;
    if (asked && w.length === 1 && isLetters(x) && x.length <= d.rack.length) return x;
    return null;
  }
  return out.join('') || null;
}

const GO: Record<string, Side> = {
  up: 'up',
  upward: 'up',
  upwards: 'up',
  north: 'up',
  down: 'down',
  downward: 'down',
  downwards: 'down',
  south: 'down',
  left: 'left',
  west: 'left',
  right: 'right',
  write: 'right',
  wright: 'right',
  east: 'right',
};
const WHICH: Record<string, Side> = {
  top: 'up',
  upper: 'up',
  higher: 'up',
  bottom: 'down',
  lower: 'down',
  left: 'left',
  leftmost: 'left',
  right: 'right',
  rightmost: 'right',
};
const VERBS = set(`draw move go take bring drag extend continue keep carry trace run make put
push pull slide shift turn head lead route reroute redraw path line stroke from start starting
begin beginning with at on for the number pair`);
const JOIN = set('join connect link complete finish close');
const ERASE = set('erase clear remove delete wipe reset undo');
const ROUTE_FILL = set(`and then next after that now it its this path line go going move moving
draw drawing turn turning head heading continue keep carry on over across by times time
square squares space spaces step steps cell cells block blocks box boxes spot spots tile tiles
unit units more also to into onto through via until till reach straight directly`);

/** A count beside a direction. */
function countAt(w: string[], i: number): { n: number; end: number } | null {
  const x = w[i];
  if (x === undefined) return null;
  if (x === 'once') return { n: 1, end: i + 1 };
  if (x === 'twice') return { n: 2, end: i + 1 };
  const r = numberAt(w, i);
  if (r) return r;
  const s = own(SOUNDS, x);
  if (s && s !== '0') {
    // "to" before a place is no count.
    if (x === 'to' && (w[i + 1]?.startsWith(MARK) || w[i + 1] === 'the')) return null;
    return { n: +s, end: i + 1 };
  }
  return null;
}

export type RouteRead = RouteSaid | { only: Omit<RouteSaid, 'legs'> } | { say: string };

/** A route such as "3 right 2, down 1". `held` is a start chosen before. */
export function readRoute(
  heard: string,
  d: RouteData,
  held?: Omit<RouteSaid, 'legs'>,
): RouteRead | null {
  const text = strip(
    plainWords(heard.replace(/(\d)([a-z])/gi, '$1 $2').replace(/([a-z])(\d)/gi, '$1 $2')),
  )
    .replace(
      /\b(?:all the way|as far as (?:it |you )?(?:can |will )?(?:goes|go|possible)(?: go)?)\b/g,
      'zzfar',
    )
    .replace(
      /\b(?:to|until|till|up to) the (?:edge|end|wall|border|other side|other end|far side)\b/g,
      'zzfar',
    )
    .replace(/\bto the (top|bottom)\b/g, (_, s) => `${s === 'top' ? 'up' : 'down'} zzfar`)
    .replace(/\b(up|down) \1 zzfar\b/g, '$1 zzfar');
  const { w, at } = marked(text);
  if (!w.length || w.length > 60) return null;
  const cellOf = (x: string | undefined): number | null | undefined => {
    const p = at(x);
    if (!p) return undefined;
    if (!p.row || !p.col || p.row < 1 || p.col < 1 || p.row > d.rows || p.col > d.cols) return null;
    return (p.row - 1) * d.cols + p.col - 1;
  };
  const OFF = { say: `The board is ${d.rows} by ${d.cols}. Say a row and a column` };

  const r: RouteSaid = { ...held, legs: [] };
  let i = 0;
  let verb = false;
  let named = false;
  const pairAt = (k: number) => {
    const n =
      numberAt(w, k) ??
      (own(SOUNDS, w[k] ?? '') && w[k] !== 'to' && w[k] !== 'for'
        ? { n: +SOUNDS[w[k]], end: k + 1 }
        : null);
    return n && n.n > 0 ? n : null;
  };
  // Who starts.
  for (; i < w.length; ) {
    const x = w[i];
    if (JOIN.has(x)) {
      r.join = true;
      verb = true;
      i++;
      continue;
    }
    if (ERASE.has(x) && !r.erase) {
      r.erase = true;
      verb = true;
      i++;
      continue;
    }
    const side = own(WHICH, x);
    if (side && !named) {
      const k = ['hand', 'side', 'one'].includes(w[i + 1]) ? i + 2 : i + 1;
      const j = ['number', 'pair'].includes(w[k]) ? k + 1 : k;
      const n = numberAt(w, j);
      // "left 2" alone is a direction.
      if (n && (!own(GO, x) || verb || w[i - 1] === 'the' || k > i + 1 || j > k)) {
        r.side = side;
        r.pair = n.n;
        named = true;
        i = n.end;
        continue;
      }
    }
    const c = cellOf(x);
    if (
      c !== undefined &&
      !named &&
      (w[i - 1] === 'from' ||
        w[i - 1] === 'at' ||
        (i === 0 && !held && !d.going) ||
        (i > 0 && ['start', 'starting', 'begin'].includes(w[i - 1])))
    ) {
      if (c === null) return OFF;
      r.from = c;
      named = true;
      i++;
      continue;
    }
    if (!named && !held) {
      const n = pairAt(i);
      if (n) {
        // "two right" carries on a path under way, unless a number was asked for.
        const counting = d.going && !verb && !!own(GO, w[n.end] ?? '');
        if (!counting) {
          r.pair = n.n;
          named = true;
          i = n.end;
          continue;
        }
      }
    }
    if (VERBS.has(x) || x === 'of' || x === 'both') {
      if (x !== 'the') verb = true;
      i++;
      continue;
    }
    break;
  }
  if (r.pair !== undefined && r.pair > d.starts.length)
    return verb || i < w.length ? { say: `There is no number ${r.pair}` } : null;
  if (r.erase) {
    const rest = w.slice(i).filter((x) => !VERBS.has(x) && !['s', "'s", 'it'].includes(x));
    return named && !rest.length ? r : null;
  }

  let far = false;
  for (; i < w.length; ) {
    const x = w[i];
    if (x === 'zzfar') {
      const last = r.legs[r.legs.length - 1];
      if (last && 'go' in last && last.n === 1 && !own(GO, w[i + 1] ?? '')) last.n = 0;
      else far = true;
      i++;
      continue;
    }
    const c = cellOf(x);
    if (c !== undefined) {
      if (c === null) return OFF;
      r.legs.push({ to: c });
      i++;
      continue;
    }
    let n = countAt(w, i);
    let k = n ? n.end : i;
    if (n)
      while (
        [
          'squares',
          'square',
          'spaces',
          'space',
          'steps',
          'step',
          'cells',
          'cell',
          'blocks',
          'block',
          'boxes',
          'spots',
          'tiles',
          'more',
          'to',
          'the',
        ].includes(w[k])
      )
        k++;
    const y = w[k];
    const go = own(GO, y ?? '');
    const back = y === 'back' || y === 'backward' || y === 'backwards';
    if (go || back) {
      i = k + 1;
      if (!n) {
        let j = i;
        if (w[j] === 'by' || (w[j] === 'for' && numberAt(w, j + 1))) j++;
        if (w[j] === 'a' || w[j] === 'another') {
          if (['square', 'space', 'step', 'cell', 'block', 'one'].includes(w[j + 1]))
            n = { n: 1, end: j + 1 };
        } else n = countAt(w, j);
        if (n) i = n.end;
        if (w[i] === 'zzfar') {
          far = true;
          i++;
        }
      }
      if (back) r.legs.push({ back: n?.n || 1 });
      else r.legs.push({ go: go!, n: far ? 0 : (n?.n ?? 1) });
      if (n && n.n < 1) return null;
      far = false;
      continue;
    }
    if (JOIN.has(x)) {
      r.join = true;
      i++;
      continue;
    }
    if (
      r.join &&
      (['together', 'them', 'up', 'both', 'pair', 'other', 'match', 'end', 'with', 'and'].includes(
        x,
      ) ||
        numberAt(w, i)?.n === r.pair)
    ) {
      i++;
      continue;
    }
    if (ROUTE_FILL.has(x)) {
      i++;
      continue;
    }
    return null;
  }
  if (far) return null;
  if (r.legs.length > 24) return { say: 'Say that path in shorter parts' };
  if (r.legs.some((l) => ('go' in l ? l.n : 'back' in l ? l.back : 0) > d.rows * d.cols))
    return { say: 'That runs off the board' };
  if (r.legs.length || r.join) {
    if (r.join && !r.pair && r.from === undefined && !d.going) return null;
    if (!r.pair && r.from === undefined && !d.going) {
      // "back" alone is for undo.
      if (r.legs.every((l) => 'back' in l)) return null;
      return { say: 'Say which number first, like "1 right 2"' };
    }
    return r;
  }
  if (!named) return null;
  const { legs: _, ...only } = r;
  return { only };
}

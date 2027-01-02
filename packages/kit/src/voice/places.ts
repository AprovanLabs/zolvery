// Reads places on a grid, such as "row 3, column 4", and the moves they name.
import { VOICE_LIMITS } from './decide';
import { numberAt, ordinalOf, plainWords, SOUNDS } from './words';

export interface Place {
  row: number;
  col: number;
}

/** What a phrase says about places on a grid. */
export interface Placed {
  places: Place[];
  /** A row or a column named without the other. */
  rows: number[];
  cols: number[];
  /** The other words, with numbers in digits. */
  rest: string[];
  /** How many of `rest` came before the first place. */
  lead: number;
}

const set = (t: string) => new Set(t.trim().split(/\s+/));
const ROW = set('row roe rho rowe roh');
const COL = set('column col collumn collum colin colon');
const axis = (w: string | undefined) =>
  w === undefined ? null : ROW.has(w) ? 'row' : COL.has(w) ? 'col' : null;

interface Axis {
  axis: 'row' | 'col';
  n: number;
  end: number;
}

/** Finds the places in a label or in speech. */
export function placesIn(text: string): Placed {
  const w = plainWords(
    text.toLowerCase().replace(/\br(\d{1,2})\s*c(\d{1,2})\b/g, 'row $1 column $2'),
  )
    .replace(/\br (\d{1,2}) c (\d{1,2})\b/, 'row $1 column $2')
    .split(' ')
    .filter(Boolean);
  const at = (i: number): Axis | null => {
    const a = axis(w[i]);
    if (a) {
      const j = w[i + 1] === 'number' ? i + 2 : i + 1;
      const r = numberAt(w, j);
      if (r) return { axis: a, n: r.n, end: r.end };
      const sound = SOUNDS[w[j]];
      // "row to column for" is row 2, column 4.
      if (sound && sound !== '0' && (a === 'row' ? axis(w[j + 1]) === 'col' : true))
        return { axis: a, n: Number(sound), end: j + 1 };
      return null;
    }
    const nth = ordinalOf(w[i]);
    const b = axis(w[i + 1]);
    return nth !== null && b ? { axis: b, n: nth, end: i + 2 } : null;
  };
  const out: Placed = { places: [], rows: [], cols: [], rest: [], lead: 0 };
  let seen = false;
  for (let i = 0; i < w.length; ) {
    const a = at(i);
    if (a) {
      let j = a.end;
      if (['and', 'of', 'in', 'the', 'at'].includes(w[j])) j++;
      if (w[j] === 'the') j++;
      const b = at(j);
      if (!seen) out.lead = out.rest.length;
      seen = true;
      if (b && b.axis !== a.axis) {
        out.places.push(a.axis === 'row' ? { row: a.n, col: b.n } : { row: b.n, col: a.n });
        i = b.end;
      } else {
        (a.axis === 'row' ? out.rows : out.cols).push(a.n);
        i = a.end;
      }
      continue;
    }
    const r = numberAt(w, i);
    out.rest.push(r ? `${r.n}` : w[i]);
    i = r ? r.end : i + 1;
  }
  if (!seen) out.lead = out.rest.length;
  return out;
}

export const samePlace = (a: Place, b: Place) => a.row === b.row && a.col === b.col;
export const placeName = ({ row, col }: Place) => `row ${row}, column ${col}`;

const FILL = set(`i i'll ill i'm im i'd id we let's lets let me gonna going want wanna would like
will can could you um uh er hmm oh well so ok okay alright please just maybe probably think guess
say it's its is are be should must that's the a an this that it there here then now and also
in into on onto at to for of with as from by inside number digit value cell box spot space tile
piece position location slot gap equals goes belongs gets has have needs need`);
const PUT = set(`put place fill set enter write add insert input lay play make use try choose
pick select take drop move go step walk tap press click`);
const CHANGE = set('change replace switch swap correct fix update overwrite');
const ERASE = set('clear erase remove delete wipe empty blank unset unfill rub scratch');
const REVEAL = set('reveal hint solve show');
/** Words that may describe a place when no move uses them. */
const LOOSE = set('square squares');
const OUT = set('out off rid away');
const isNum = (w: string) => /^\d+$/.test(w);

const stem = (w: string) =>
  w.length > 4 ? w.replace(/(ally|al|ly|ing|ed|es|s)$/, '').replace(/e$/, '') : w;
const alike = (a: string, b: string) => a === b || stem(a) === stem(b);

type Kind = 'put' | 'erase' | 'other';

export interface GridMove {
  label: string;
  aliases?: readonly string[];
}

interface Read {
  places: Place[];
  kind: Kind;
  verb: string;
  /** Words that tell this move from others at the same place. */
  what: string[];
  also: string[];
}

const erases = (w: string[]) =>
  ERASE.has(w[0]) ||
  ((w[0] === 'take' || w[0] === 'get') &&
    (w.includes('out') || w.includes('off') || w.includes('rid')));

function readMove({ label, aliases = [] }: GridMove): Read | null {
  if (/\b(rows|columns)\b/i.test(label)) return null;
  const { places, rows, cols, rest } = placesIn(label);
  if (!places.length || rows.length || cols.length) return null;
  const verb = rest[0] ?? '';
  const kind: Kind = erases(rest) ? 'erase' : PUT.has(verb) || !verb ? 'put' : 'other';
  const body = rest
    .slice(1)
    .filter((w) => w !== 'empty' && !(kind === 'erase' && (w === 'out' || w === 'off')));
  const what = body.filter((w) => !FILL.has(w));
  const also = aliases.flatMap((a) => placesIn(a).rest).filter((w) => !FILL.has(w));
  return { places, kind, verb, what, also };
}

/** What a phrase naming places on a grid asks for. */
export type GridReading =
  | { kind: 'go'; pick: number }
  | { kind: 'ask'; options: number[] }
  /** One place with many moves: the number or other word is still missing. */
  | { kind: 'more'; place: Place; options: number[] }
  | { kind: 'miss' };

/**
 * Which of `moves` a phrase such as "5 in row 2, column 9" means. Null when
 * the phrase names no place or says more than this can read. `within` limits
 * the reading to one place chosen before.
 */
export function spokenGridMove(
  heard: string,
  moves: readonly GridMove[],
  within?: Place,
  most = 3,
): GridReading | null {
  const said = placesIn(heard);
  if (said.rows.length || said.cols.length) return null;
  let places = said.places;
  if (!places.length) {
    if (!within) return null;
    places = [within];
  }
  const all = moves.map(readMove);
  const idx = all.flatMap((r, i) => (r ? [i] : []));
  if (!idx.length) return null;

  let words = said.rest;
  // "change the 7 in row 1, column 7 to 8".
  const changing = words.some((w) => CHANGE.has(w));
  let nums = words.filter(isNum);
  if (changing && nums.length === 2) {
    const k = words.indexOf(nums[0]);
    words = [...words.slice(0, k), ...words.slice(k + 1)];
    nums = [nums[1]];
  }
  const lead = words.find((w) => !FILL.has(w)) ?? '';
  const used = (w: string) => idx.some((i) => all[i]!.what.includes(w) || all[i]!.verb === w);
  const erase =
    words.some((w) => ERASE.has(w)) ||
    (['take', 'get'].includes(lead) && words.some((w) => OUT.has(w)));
  const content = words
    .map((w) => (REVEAL.has(w) && w !== 'reveal' && used('reveal') && !used(w) ? 'reveal' : w))
    .filter(
      (w) =>
        !FILL.has(w) &&
        !(LOOSE.has(w) && !used(w)) &&
        !(erase && (ERASE.has(w) || OUT.has(w) || w === 'take' || w === 'get')),
    );

  const here = idx.filter((i) => {
    const p = all[i]!.places;
    return p.length === places.length && p.every((x, k) => samePlace(x, places[k]));
  });

  if (!here.length) {
    // A cell that can't be filled, on a board whose moves each fill one cell.
    const simple = idx.every((i) => all[i]!.places.length === 1);
    const fills = idx.some((i) => all[i]!.kind === 'put' && all[i]!.what.some(isNum));
    const plain = content.every((w) => isNum(w) || PUT.has(w) || CHANGE.has(w));
    const whole = moves.every((m, i) => all[i] || !/\b(row|column)s? \d/i.test(m.label));
    return simple && fills && plain && whole && places.length === 1 ? { kind: 'miss' } : null;
  }

  // One kind of move besides erasing, such as "Jump from … to …".
  const kinds = new Set(idx.filter((i) => all[i]!.kind !== 'erase').map((i) => all[i]!.verb));
  const lone = kinds.size === 1 && !REVEAL.has([...kinds][0]);
  const fits = (r: Read) => {
    const known = (w: string) =>
      alike(w, r.verb) || r.what.some((x) => alike(w, x)) || r.also.some((x) => alike(w, x));
    if (erase && r.kind !== 'erase') {
      // "clear" may be another name for uncovering.
      return (
        content.every((w) => known(w) || PUT.has(w)) &&
        words.some((w) => ERASE.has(w) && r.also.includes(w))
      );
    }
    if (!erase && r.kind === 'erase')
      return content.some((w) => r.also.includes(w)) && content.every(known);
    return content.every(
      (w) =>
        known(w) ||
        (r.kind === 'put' && (PUT.has(w) || CHANGE.has(w))) ||
        (r.kind === 'erase' && CHANGE.has(w)) ||
        (r.kind === 'other' &&
          PUT.has(w) &&
          (lone || r.what.some((x) => content.some((c) => alike(c, x))))),
    );
  };
  let hits = here.filter((i) => fits(all[i]!));

  if (!content.length && !erase) {
    const puts = here.filter((i) => all[i]!.kind === 'put');
    // A cell that takes a number waits for one. Elsewhere every move there is open.
    hits =
      puts.length && puts.every((i) => all[i]!.what.some(isNum))
        ? puts
        : here.filter((i) => all[i]!.kind !== 'erase' && !REVEAL.has(all[i]!.verb));
    if (!hits.length) hits = here;
  } else if (!hits.length) {
    // A number this cell can't take.
    const numbered = here.some((i) => all[i]!.kind === 'put' && all[i]!.what.some(isNum));
    const plain = content.every((w) => isNum(w) || PUT.has(w) || CHANGE.has(w));
    return numbered && plain && nums.length === 1 ? { kind: 'miss' } : null;
  } else if (hits.length > 1) {
    // Prefer moves whose every telling word was said.
    const full = hits.filter((i) => all[i]!.what.every((x) => content.some((c) => alike(c, x))));
    if (full.length) hits = full;
    const named = hits.filter((i) => content.some((c) => alike(c, all[i]!.verb)));
    if (named.length) hits = named;
  }
  if (within && !said.places.length && !content.length && !erase) return null;
  if (hits.length === 1) return { kind: 'go', pick: hits[0] };
  if (hits.length <= most) return { kind: 'ask', options: hits };
  return places.length === 1 ? { kind: 'more', place: places[0], options: hits } : null;
}

const PICKING = set(`pick picking choose choosing select selecting mark marking take find found
circle highlight connect join link start starting starts begin beginning end ending ends finish
finishing through thru until till between word letter letters both ends`);

/** The items whose places `heard` names, in order, or null. */
export function spokenPlaces(
  heard: string,
  items: readonly GridMove[],
  also: readonly string[] = [],
  whole = 0,
): number[] | null {
  const said = placesIn(heard);
  if (!said.places.length || said.rows.length || said.cols.length) return null;
  const spots = items.map((x) => placesIn(x.label));
  const got: number[] = [];
  for (const p of said.places) {
    const i = spots.findIndex((s) => s.places.length === 1 && samePlace(s.places[0], p));
    if (i < 0 || got.includes(i)) return null;
    got.push(i);
  }
  const known = new Set([
    ...also.flatMap((a) => placesIn(a).rest),
    ...got.flatMap((i) => spots[i].rest),
  ]);
  const odd = said.rest.flatMap((w, i) =>
    FILL.has(w) || PICKING.has(w) || known.has(w) ? [] : [i],
  );
  if (!odd.length) return got;
  // "I found gazelle from row 1, column 7 to row 6, column 7".
  const lead = said.rest.slice(0, said.lead);
  const named =
    whole > 1 &&
    got.length === whole &&
    odd.length <= 3 &&
    odd.every((i) => i < said.lead && !isNum(said.rest[i])) &&
    ['from', 'at', 'between'].includes(lead[lead.length - 1]) &&
    !lead.some((w) => /^(not|no|don't|dont|never|where|what|which|how)$/.test(w));
  return named ? got : null;
}

/** A move on a grid with what the model would read about it. */
export interface GridFacts extends GridMove {
  facts: readonly string[];
}

/** Lists longer than this are cut down before a model reads them. */
export const LARGE_GRID = 40;
/** Most moves on cells sent along with the others. */
const SHORT = 24;
const ROOM = 110;

const bareFact = (f: string) => f.replace(/^(from|to): /, '');

/** Facts of a move on a grid without those its label already gives. */
export function trimFacts(
  label: string,
  facts: readonly string[],
  keep: ReadonlySet<string> = new Set(),
) {
  const { places, rest } = placesIn(label);
  const out: string[] = [];
  const seen = new Set<string>();
  let used = 0;
  for (const raw of facts) {
    let f = bareFact(raw).trim();
    const drawn = /^row (\d+) from top, column (\d+) from left$/.exec(f);
    if (drawn && places.some((p) => p.row === +drawn[1] && p.col === +drawn[2])) continue;
    if (/^region \d+$/.test(f) && !keep.has('region')) continue;
    if (/^(to|from) (erase|clear)$/i.test(f)) continue;
    const cell = /^(?:(?:to|from) )?row (\d+), column (\d+)(?:, (.*))?$/i.exec(f);
    if (cell && places.some((p) => p.row === +cell[1] && p.col === +cell[2])) {
      const holds = (cell[3] ?? '')
        .split(', ')
        .filter(
          (x) =>
            x &&
            x !== 'empty' &&
            !rest.includes(x.toLowerCase()) &&
            !(/^region \d+$/.test(x) && !keep.has('region')),
        )
        .join(', ');
      if (!holds) continue;
      f = `holds ${holds}`;
    }
    const k = f.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    const wanted = plainWords(f)
      .split(' ')
      .some((w) => keep.has(w));
    if (used + f.length > ROOM && !wanted) continue;
    used += f.length + 2;
    out.push(f);
  }
  return out;
}

const UP = set('top upper up north above');
const DOWN = set('bottom lower down south below');
const LEFT = set('left leftmost west');
const RIGHT = set('right rightmost east');
const MID = set('middle center centre central mid');

/**
 * The moves of a large grid worth sending to a model for `heard`, as indexes
 * in their first order. Moves that name no place always go. Null when the list
 * isn't a large grid.
 */
export function shortlist(
  moves: readonly GridFacts[],
  heard: string,
  size?: { rows: number; cols: number },
): number[] | null {
  if (moves.length <= LARGE_GRID) return null;
  const read = moves.map(readMove);
  const cells = moves.flatMap((_, i) => (read[i] ? [i] : []));
  if (cells.length < moves.length * 0.7) return null;
  const tools = moves.flatMap((_, i) => (read[i] ? [] : [i]));
  const R = Math.max(size?.rows ?? 0, ...cells.map((i) => read[i]!.places[0].row));
  const C = Math.max(size?.cols ?? 0, ...cells.map((i) => read[i]!.places[0].col));

  // "are my numbers right" and "what's left" name no side.
  const said = placesIn(
    plainWords(heard).replace(
      /\b(is|are|was|were|am|numbers|answers|everything|all|this|that|it|they|looks?|seems?|what's|whats|that's|thats|it's|its|got|have|how many|anything|nothing|something|ones?) (all |still )?(right|left|correct)\b/,
      '$1',
    ),
  );
  const words = said.rest.filter((w) => !FILL.has(w));
  const nums = words.filter(isNum);
  const has = (s: Set<string>) => words.some((w) => s.has(w));
  const corner = words.some((w) => w.startsWith('corner'));
  const erase =
    words.some((w) => ERASE.has(w)) || (words.includes('take') && words.some((w) => OUT.has(w)));
  const side = (w: string) =>
    UP.has(w) || DOWN.has(w) || LEFT.has(w) || RIGHT.has(w) || MID.has(w) || w.startsWith('corner');
  // Boards where each move puts one number in one cell.
  const numbered =
    cells.filter((i) => {
      const { kind, what } = read[i]!;
      return kind === 'put' && what.length === 1 && isNum(what[0]);
    }).length >
    cells.length / 2;

  const factWords = new Map(
    cells.map((i) => [
      i,
      new Set(moves[i].facts.filter((f) => !/region \d/.test(f)).flatMap((f) => placesIn(f).rest)),
    ]),
  );
  // Words found in most moves tell nothing apart.
  const telling = words.filter((w) => {
    if (isNum(w) || side(w) || ERASE.has(w) || w.length < 3) return false;
    const n = cells.filter((i) => factWords.get(i)!.has(w) || read[i]!.what.includes(w)).length;
    return n > 0 && n < cells.length * 0.8;
  });
  const verbs = words.filter((w) => !PUT.has(w) && !isNum(w));
  const kinds = new Set(cells.map((i) => read[i]!.verb));

  // On some boards "down" or "left" is part of the move itself.
  const sided = cells.some((i) => read[i]!.what.some((w) => side(w) && words.includes(w)));

  const score = (i: number) => {
    const r = read[i]!;
    const p = r.places[0];
    const f = factWords.get(i)!;
    let n = 0;
    if (said.places.some((q) => r.places.some((x) => samePlace(x, q)))) n += 20;
    if (said.rows.includes(p.row)) n += 8;
    if (said.cols.includes(p.col)) n += 8;
    for (const d of nums) {
      if (r.what.includes(d)) n += 10;
      else if (f.has(d)) n += 6;
    }
    // "9 6 9" may be a row, a column, and a number.
    if (nums.length === 3 && !said.places.length && !said.rows.length) {
      const [a, b, c] = nums.map(Number);
      if (
        (p.row === a && p.col === b && r.what.includes(`${c}`)) ||
        (p.row === b && p.col === c && r.what.includes(`${a}`))
      )
        n += 20;
    }
    for (const w of telling) {
      if (r.what.some((x) => alike(w, x))) n += 5;
      else if (f.has(w)) n += 2;
    }
    if (kinds.size > 1 && verbs.some((w) => alike(w, r.verb) || r.also.includes(w))) n += 3;
    if (erase) n += r.kind === 'erase' ? 10 : 0;
    const y = R > 1 ? (p.row - 1) / (R - 1) : 0.5;
    const x = C > 1 ? (p.col - 1) / (C - 1) : 0.5;
    const near = (d: number) => Math.max(0, 6 - d * 12);
    if (!sided) {
      if (has(UP)) n += near(y);
      if (has(DOWN)) n += near(1 - y);
      if (has(LEFT)) n += near(x);
      if (has(RIGHT)) n += near(1 - x);
      if (has(MID)) n += near(Math.hypot(x - 0.5, y - 0.5));
      if (corner) n += near(Math.hypot(Math.min(x, 1 - x), Math.min(y, 1 - y)));
    }
    return n;
  };

  const ranked = cells.map((i) => ({ i, n: score(i) })).sort((a, b) => b.n - a.n || a.i - b.i);
  const top = ranked[0].n;
  const room = Math.max(0, VOICE_LIMITS.choices - tools.length);
  let kept: number[];
  if (top >= 3) {
    const close = ranked.filter((x) => x.n >= top - 4);
    const best = close.filter((x) => x.n >= top - 1);
    kept = (
      close.length <= SHORT
        ? close
        : best.length > SHORT
          ? spread(best, SHORT)
          : close.slice(0, SHORT)
    ).map((x) => x.i);
  } else if (numbered && tools.length) {
    // Without a number or a place, only erasing or a tool can be meant.
    kept = spread(
      cells.filter((i) => read[i]!.kind === 'erase'),
      8,
    );
  } else kept = spread(cells, room);
  return [...tools, ...kept].sort((a, b) => a - b);
}

/** At most `n` of `list`, evenly apart. */
export function spread<T>(list: readonly T[], n: number): T[] {
  if (list.length <= n) return [...list];
  return Array.from({ length: n }, (_, i) => list[Math.floor((i * list.length) / n)]);
}
export * from './board';
export * from './board-short';

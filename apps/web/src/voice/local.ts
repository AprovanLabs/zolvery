// Commands understood without a model: words to enter, several picks at once,
// places on a grid, and undo.
import type { MiniAction, MiniThing } from 'zolvery/runtime';
import {
  donePicking,
  fixedCommand,
  inDigits,
  type Place,
  placeName,
  placesIn,
  plainWords,
  spokenGridMove,
  spokenPicks,
  spokenPlaces,
  VOICE_LIMITS,
} from 'zolvery/voice';
import { type Choice, choicesOf, inputFor, type Moment, pickChoices, type Touch } from './choices';
import { placeExample, sample, thingName } from './wording';

const wordsOf = (t: string) => plainWords(t).split(' ').filter(Boolean);
const stem = (w: string) => w.replace(/(ing|ed|es|s)$/, '');

/** Words that ask for help or an end, which another move may answer. */
const ASIDE = new Set(
  `hint hints clue clues reveal pass skip next continue quit concede surrender forfeit resign
  fold undo reset restart shuffle repeat huh hmm umm okay yeah thanks sorry dunno idk`.split(/\s+/),
);
/** Everyday words that may be an answer or only talk. Said alone, they count as a guess. */
const TALK = new Set(
  `back what sure why who how wow whoa oops cool nice great really pardon hello hey bye
  please maybe again done finish check show stuck hard easy never nothing`.split(/\s+/),
);
/** Words that may open an entry and also stand as one. */
const OPENS = new Set(['guess', 'try', 'enter', 'type', 'spell', 'play', 'say', 'claim', 'word']);

const thingsOf = (m: Moment) => {
  const at = new Map<number, MiniThing>();
  for (const g of m.seen.groups)
    for (const t of g.things) if (t.target !== undefined) at.set(t.target, t);
  return at;
};

const wordOf = (c: Choice) => c.label.split(' ').slice(1).join(' ').toLowerCase();

/** A word said outright while other moves are on offer. */
function aside(m: Moment, a: MiniAction, heard: string): Choice | null {
  const c = inputFor(m, a, heard);
  if (!c) return null;
  const word = wordOf(c);
  const said = wordsOf(heard);
  if (
    ASIDE.has(word) ||
    fixedCommand(word) ||
    (said.length === 1 && (OPENS.has(word) || wordsOf(a.label)[0] === word))
  )
    return null;
  const other = new Set(
    m.seen.actions
      .filter((x) => x !== a)
      .flatMap((x) => [x.label, ...(x.aliases ?? [])].flatMap(wordsOf))
      .map(stem),
  );
  return other.has(stem(word)) ? null : c;
}

const entries = (m: Moment) =>
  m.seen.actions.filter((a) => a.kind === 'enter' && !a.keys?.every((k) => /^\d$/.test(k)));

/** Fixed words that stay commands even where they would fit. */
const KEPT = new Set(['cancel', 'confirm', 'wait', 'yes', 'yeah', 'yep', 'nah', 'now']);

/** The entry a fixed command such as "stop" or "help" could also be. */
export function commandEntry(m: Moment, heard: string): Choice | null {
  const h = plainWords(heard);
  if (h.includes(' ') || h.length < 3 || KEPT.has(h)) return null;
  for (const a of entries(m)) {
    const c = inputFor(m, a, `enter ${h}`);
    if (c) return c;
  }
  return null;
}

/** What to say to enter a word that is also a command. */
export const entryTip = (c: Choice) => `${c.label.split(' ')[0]} ${wordOf(c)}`;

const ONWARD =
  /^((ok|okay|um|uh) )?(let'?s |i'?ll )?(next|skip|pass|move on|go on|go next|go to (the )?next|another)( (one|it|this|this one|that|that one|ahead))?( (one|clue|question|word|please))*$/;
const BACKWARD =
  /^((ok|okay|um|uh) )?((go |move )?back|previous|prev|last one|the last one|(go )?(back )?to (the )?(previous|last|one before))( (one|clue|question|word|please))*$/;

/** The move that steps to the next or previous thing beside an entry. */
export function stepBeside(m: Moment, list: readonly Choice[], heard: string): Choice | null {
  if (!entries(m).length && !m.seen.actions.some((a) => a.kind === 'answer')) return null;
  const h = plainWords(heard);
  const way = ONWARD.test(h) ? /^next \w+$/ : BACKWARD.test(h) ? /^previous \w+$/ : null;
  if (!way) return null;
  const hits = list.filter((c) => c.move && c.names.some((n) => way.test(n)));
  return hits.length === 1 ? hits[0] : null;
}

const NOT_ENTRY = new Set(
  'now instead then too first clue word answer entry is it one across down thanks'.split(' '),
);
const digits = (t: string) => inDigits(t).join(' ');
const CHOOSES = /^(choose|select|pick|go to|switch to|answer|open) /;

/**
 * An entry for a named thing: "5 across is rafts" or "rafts for 5 across".
 * When that thing has to be chosen first, the choice carries the entry.
 */
function namedEntry(m: Moment, list: readonly Choice[], heard: string): Choice | null {
  const [a] = entries(m);
  if (!a) return null;
  const h = digits(heard).replace(/^(i think |i guess |and |for |the answer (to|for) )+/, '');
  const own = digits(a.label);
  const ways = (name: string): string | null => {
    const esc = name.replace(/[^\p{L}\p{N} ]/gu, '');
    const before = new RegExp(`^${esc}(?: is| should be| must be| could be| equals|:)? (.+)$`).exec(
      h,
    );
    if (before) return before[1];
    const after = new RegExp(`^(.+?) (?:for|in|at|on) ${esc}$`).exec(h);
    return after ? after[1] : null;
  };
  const fits = (w: string) =>
    (/^\p{L}{2,}$/u.test(w) || /^(\p{L} )+\p{L}$/u.test(w)) &&
    !ASIDE.has(w) &&
    !TALK.has(w) &&
    !NOT_ENTRY.has(w) &&
    !fixedCommand(w);
  for (const c of list) {
    if (!c.move || c.caution || c.icon !== 'choose') continue;
    const label = digits(c.label);
    if (!CHOOSES.test(label)) continue;
    const name = label.replace(CHOOSES, '');
    if (!/\d/.test(name)) continue;
    if (h.replace(/^(go to |choose |select |pick |switch to )/, '') === name) return c;
    const w = ways(name);
    if (w && fits(w)) return { ...c, label: `${c.label}: ${w.toUpperCase()}`, enters: w };
  }
  // The thing already chosen.
  const tail = /\b(\d+ \p{L}+|\p{L}+ \d+)$/u.exec(own)?.[1];
  const w = tail ? ways(tail) : null;
  return w && fits(w) ? inputFor(m, a, `enter ${w}`) : null;
}

const pickOf = (m: Moment, a: MiniAction) => m.frame.shown.picks[a.of ?? -1];
/** Picks past those of the view arrange a `groups` part in order. */
const arranges = (m: Moment, a: MiniAction) => !pickOf(m, a);

/** Whether `x` is one of the sets offered outright for pick `a`. */
function offers(m: Moment, a: MiniAction, x: MiniAction) {
  const p = pickOf(m, a);
  if (!p || x.kind !== 'move' || x.move?.[0] !== p.move?.[0]) return false;
  const lead = p.after ?? [];
  const set = x.targets.slice(lead.length);
  return (
    lead.every((t, i) => x.targets[i] === t) &&
    set.every((t) => p.from.includes(t)) &&
    !m.frame.shown.taps.some((t) => t.move && JSON.stringify(t.move) === JSON.stringify(x.move))
  );
}

/** The choice that takes `picked` in pick `a`, finishing once that says it all. */
function taking(m: Moment, a: MiniAction, before: number[], more: number[]): Choice | null {
  const picked = [...before, ...more];
  if (picked.length > (a.max ?? 1)) return null;
  const list = pickChoices(m, a, picked);
  const all = list[0]?.move ? list[0] : null;
  // Naming several at once, or the last one, completes the move. An
  // arrangement goes on until everything has its place.
  if (all && (picked.length === a.max || (more.length > 1 && !arranges(m, a)))) return all;
  const last = more[more.length - 1];
  const one = pickChoices(m, a, picked.slice(0, -1)).find(
    (c) => c.next && 'pick' in c.next && c.next.picked.at(-1) === last,
  );
  if (!one) return null;
  if (more.length === 1) return one;
  const at = thingsOf(m);
  return {
    ...one,
    label: `Choose ${more.map((t) => thingName(at.get(t)?.label ?? '')).join(', ')}`,
  };
}

/** Whether two picks make the same kind of move, as parts of one split board do. */
function twins(m: Moment, a: MiniAction, b: MiniAction) {
  const [p, q] = [pickOf(m, a), pickOf(m, b)];
  return (
    a !== b &&
    b.kind === 'pick' &&
    !!p?.move &&
    !!q?.move &&
    !p.sets &&
    !q.sets &&
    a.min === b.min &&
    a.max === b.max &&
    JSON.stringify(p.move) === JSON.stringify(q.move) &&
    JSON.stringify(p.after ?? []) === JSON.stringify(q.after ?? [])
  );
}

function picksOf(m: Moment, a: MiniAction, picked: number[], heard: string): Choice | null {
  const at = thingsOf(m);
  const left = a.targets.filter((t) => !picked.includes(t) && at.has(t));
  const items = left.map((t) => at.get(t)!);
  const also = [a.label, ...(a.aliases ?? [])];
  const whole = a.min === a.max ? (a.max ?? 0) - picked.length : 0;
  // Places on a grid are read in order or not at all.
  const placed =
    placesIn(heard).places.length > 0 && items.some((x) => placesIn(x.label).places.length === 1);
  const got = placed ? spokenPlaces(heard, items, also, whole) : spokenPicks(heard, items, also);
  return (
    got &&
    taking(
      m,
      a,
      picked,
      got.map((i) => left[i]),
    )
  );
}

/** Several things, or one, named for pick `a`. */
export function picksIn(m: Moment, a: MiniAction, picked: number[], heard: string): Choice | null {
  if (picked.length && donePicking(heard)) {
    const all = pickChoices(m, a, picked)[0];
    if (all?.move) return all;
  }
  const c = picksOf(m, a, picked, heard);
  if (c || !picked.length || !placesIn(heard).places.length) return c;
  // A board split into overlapping picks goes on in whichever holds them all.
  for (const b of m.seen.actions)
    if (twins(m, a, b) && picked.every((t) => b.targets.includes(t))) {
      const d = picksOf(m, b, picked, heard);
      if (d) return d;
    }
  return null;
}

const OPENING = new Set(
  `i i'd i'll want wanna would like to let me let's can could please choose pick select decide
  which what some my own the a few of cards card things ones myself manually other different
  custom specific`.split(/\s+/),
);

/** The one free pick that "choose which cards to pass" opens. */
function opening(m: Moment, list: readonly Choice[], h: string): Choice | null {
  const free = list.filter((c) => c.next && 'pick' in c.next);
  if (free.length !== 1) return null;
  const a = (free[0].next as { pick: MiniAction }).pick;
  const others = list.filter((c) => c !== free[0]);
  if (!others.every((c) => c.touch && offers(m, a, c.touch.a))) return null;
  const own = new Set(free[0].names.flatMap(wordsOf));
  const w = wordsOf(h);
  const asks = w.some((x) => ['choose', 'pick', 'select', 'decide', 'myself', 'own'].includes(x));
  return asks && w.every((x) => OPENING.has(x) || own.has(x)) ? free[0] : null;
}

/** What was understood without a model. */
export type Reading = { go: Choice } | { ask: Choice[] } | { miss: true };

/** The move at a place on a grid, or at `cell` when no place is named. */
export function gridChoice(list: readonly Choice[], heard: string, cell?: Place): Reading | null {
  if (!list.some((c) => c.grid)) return null;
  const r = spokenGridMove(
    heard,
    list.map((c) =>
      c.grid && c.move ? { label: c.label, aliases: c.touch?.a.aliases } : { label: '' },
    ),
    cell,
    VOICE_LIMITS.options,
  );
  if (!r) return null;
  if (r.kind === 'go') return { go: list[r.pick] };
  if (r.kind === 'ask') return { ask: r.options.map((i) => list[i]) };
  if (r.kind === 'miss') return { miss: true };
  const among = r.options.map((i) => list[i]);
  const name = placeName(r.place);
  const touch = cellOf(among);
  return {
    go: {
      label: name[0].toUpperCase() + name.slice(1),
      text: '',
      icon: among[0].icon,
      names: [],
      next: { cell: r.place, among },
      ...(touch ? { touch } : {}),
    },
  };
}

/** The one target that every move at a place shares. */
function cellOf(among: readonly Choice[]): Touch | null {
  const first = among[0].touch;
  if (!first) return null;
  const shared = [...new Set(first.targets)].filter((t) =>
    among.every((c) => c.touch?.targets.includes(t)),
  );
  return shared.length === 1 ? { m: first.m, a: first.a, targets: shared, set: true } : null;
}

/** What was meant by `heard` beside the moves on offer, when no model is needed. */
export function localChoice(m: Moment, list: readonly Choice[], heard: string): Reading | null {
  if (fixedCommand(heard)) return null;
  const h = plainWords(heard).replace(/ please$/, '');
  const named = list.filter((c) => c.names.includes(h) || plainWords(c.label) === h);
  if (named.length) {
    // A name shared by a pick and the sets it offers opens the pick.
    const free = named.filter((c) => c.next && 'pick' in c.next);
    if (free.length !== 1) return null;
    const a = (free[0].next as { pick: MiniAction }).pick;
    return named.every((c) => c === free[0] || (c.touch && offers(m, a, c.touch.a)))
      ? { go: free[0] }
      : null;
  }
  const beside = stepBeside(m, list, heard) ?? namedEntry(m, list, heard);
  if (beside) return { go: beside };
  const found: { a: MiniAction; c: Choice }[] = [];
  for (const a of m.seen.actions) {
    if (a.kind === 'enter') {
      const c = aside(m, a, heard);
      if (c) return TALK.has(h) ? { ask: [c] } : { go: c };
    } else if (a.kind === 'pick' && (a.max ?? 1) > 1) {
      // "Call their bluff" shares a word with another move and may mean it.
      const own = new Set(wordsOf(a.label));
      const other = new Set(
        m.seen.actions
          .filter((x) => x !== a && x.kind !== 'pick' && !offers(m, a, x))
          .flatMap((x) => wordsOf(x.label).slice(0, 1))
          .filter((w) => !own.has(w)),
      );
      if (wordsOf(h).some((w) => other.has(w))) continue;
      // Input that waits behind other taps is left to the model from here.
      if (pickOf(m, a)?.after) continue;
      const c = picksOf(m, a, [], heard);
      if (c) found.push({ a, c });
    }
  }
  if (found.length === 1) return { go: found[0].c };
  if (found.length > 1) {
    // The same things in overlapping picks are one move. Others are left to the model.
    const [x, ...more] = found;
    const key = (c: Choice) => JSON.stringify(c.move ?? null);
    return more.every((y) => twins(m, x.a, y.a) && key(y.c) === key(x.c)) ? { go: x.c } : null;
  }
  const open = opening(m, list, h);
  return open ? { go: open } : gridChoice(list, heard);
}

const STEP_BACK =
  /^(takes? back|removes?|undoes|rewinds?|cuts?|erases?|goes back)\s+(1|one|a|an)\b(?! later)/i;
const MORE_BACK = /\b(also )?(undoes|takes? back|removes?|rewinds?)\s+(\d+)\b/i;

/**
 * The move "undo" means. One move when it is clear, several when the model
 * should choose, and none when nothing here goes back.
 */
export function undoIn(m: Moment, list: readonly Choice[] = choicesOf(m)): Choice[] {
  const facts = new Map(
    m.seen.actions.filter((a) => a.move).map((a) => [JSON.stringify(a.move), a.about ?? []]),
  );
  const about = (c: Choice) => facts.get(JSON.stringify(c.move)) ?? [];
  const open = list.filter((c) => c.move && !c.caution);
  const only = (l: Choice[]) => (l.length === 1 ? l : null);

  const called = open.filter((c) => c.move![0] === 'undo' || /\bundo\b/i.test(c.label));
  const backs = open.filter((c) => c.icon === 'undo' || called.includes(c));
  if (!backs.length) return [];
  const sure = only(called);
  if (sure) return sure;

  const among = called.length ? called : backs;
  const step = only(among.filter((c) => about(c).some((f) => STEP_BACK.test(f))));
  if (step) return step;
  // Of several undos, the one that takes nothing else with it.
  if (called.length > 1) {
    const lone = only(called.filter((c) => !about(c).some((f) => MORE_BACK.test(f))));
    if (lone) return lone;
  }
  const named = only(
    among.filter(
      (c) =>
        /\b(latest|last|previous|most recent)\b/i.test(c.label) ||
        c.names.some((n) => /^(undo|take back|go back)$/.test(n)),
    ),
  );
  if (named) return named;
  if (backs.length === 1) return backs;
  return among;
}

/** What to say to fill the place chosen before. */
export function cellHint(cell: Place, among: readonly Choice[]) {
  const nums = among.every((c) => /\d/.test(placesIn(c.label).rest.join(' ')));
  return `${nums ? 'Which number' : 'What goes'} in ${placeName(cell)}?`;
}

/** Examples for the help list, and how many more there are. */
export function helpList(m: Moment, list: readonly Choice[]): { some: Choice[]; more: number } {
  if (m.own?.help) return { some: m.own.help(list), more: 0 };
  const at = thingsOf(m);
  let eg: Choice | null = null;
  const out: Choice[] = [];
  for (const c of list) {
    const a = c.next && 'pick' in c.next ? c.next.pick : null;
    const label =
      a && a.min === a.max
        ? placeExample(
            a.targets.map((t) => at.get(t)?.label ?? ''),
            a.max ?? 0,
          )
        : null;
    if (!label) out.push(c);
    else eg ??= { ...c, label };
  }
  const some = eg ? [eg, ...sample(out, 5)] : sample(out);
  return { some, more: out.length + (eg ? 1 : 0) - some.length };
}

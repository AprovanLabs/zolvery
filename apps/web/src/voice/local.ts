// Commands understood without a model: words to enter, several picks at once, and undo.
import type { MiniAction, MiniThing } from 'zolvery/runtime';
import { donePicking, fixedCommand, plainWords, spokenPicks } from 'zolvery/voice';
import { type Choice, choicesOf, inputFor, type Moment, pickChoices } from './choices';
import { thingName } from './wording';

const wordsOf = (t: string) => plainWords(t).split(' ').filter(Boolean);
const stem = (w: string) => w.replace(/(ing|ed|es|s)$/, '');

/** Words that ask for help or an end, which another move may answer. */
const ASIDE = new Set(
  `hint hints clue clues reveal pass skip next continue quit concede surrender forfeit resign
  fold undo reset restart shuffle repeat huh hmm umm okay yeah thanks sorry dunno idk`.split(/\s+/),
);
/** Words that may open an entry and also stand as one. */
const OPENS = new Set(['guess', 'try', 'enter', 'type', 'spell', 'play', 'say', 'claim', 'word']);

const thingsOf = (m: Moment) => {
  const at = new Map<number, MiniThing>();
  for (const g of m.seen.groups)
    for (const t of g.things) if (t.target !== undefined) at.set(t.target, t);
  return at;
};

/** A word said outright while other moves are on offer. */
function aside(m: Moment, a: MiniAction, heard: string): Choice | null {
  const c = inputFor(m, a, heard);
  if (!c) return null;
  const word = c.label.split(' ').slice(1).join(' ').toLowerCase();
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

/** Several things, or one, named for pick `a`. */
export function picksIn(m: Moment, a: MiniAction, picked: number[], heard: string): Choice | null {
  if (picked.length && donePicking(heard)) {
    const all = pickChoices(m, a, picked)[0];
    if (all?.move) return all;
  }
  const at = thingsOf(m);
  const left = a.targets.filter((t) => !picked.includes(t) && at.has(t));
  const got = spokenPicks(
    heard,
    left.map((t) => at.get(t)!),
    [a.label, ...(a.aliases ?? [])],
  );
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

/** What was meant by `heard` beside the moves on offer, when no model is needed. */
export function localChoice(m: Moment, list: readonly Choice[], heard: string): Choice | null {
  if (fixedCommand(heard)) return null;
  const h = plainWords(heard).replace(/ please$/, '');
  const named = list.filter((c) => c.names.includes(h) || plainWords(c.label) === h);
  if (named.length) return null;
  const found: Choice[] = [];
  for (const a of m.seen.actions) {
    if (a.kind === 'enter') {
      const c = aside(m, a, heard);
      if (c) return c;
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
      const c = picksIn(m, a, [], heard);
      if (c) found.push(c);
    }
  }
  // Things that fit several picks are left to the model.
  return found.length === 1 ? found[0] : null;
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

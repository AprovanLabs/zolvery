// Turns what a mini view describes into choices a player can ask for aloud.
import {
  type MiniAction,
  type MiniDescription,
  type MiniFrame,
  type MiniThing,
  type MiniWords,
  type Move,
  miniInputMove,
} from 'zolvery/runtime';
import {
  describeChoice,
  distinctLabels,
  isFinal,
  plainWords,
  spokenEntry,
  spokenNumber,
  VOICE_LIMITS,
  type VoiceIcon,
} from 'zolvery/voice';

/** One thing the player can ask for now. */
export interface Choice {
  /** Shown to the player. */
  label: string;
  /** Read by the model. */
  text: string;
  icon: VoiceIcon;
  /** Always asks before it plays. */
  final?: boolean;
  /** The move it makes. */
  move?: Move;
  /** Or a step that leads to more choices. */
  next?: { pick: MiniAction; picked: number[] } | { ask: MiniAction };
  /** Words that name it exactly. */
  names: string[];
  /** Where it shows on the board. */
  touch?: Touch;
}

/** The targets of a choice in the moment it belongs to. */
export interface Touch {
  m: Moment;
  a: MiniAction;
  targets: number[];
  /** True when the targets are a set picked together. */
  set?: boolean;
}

const touch = (m: Moment, a: MiniAction, targets = a.targets, set = false) => ({
  touch: { m, a, targets, ...(set ? { set } : {}) },
});

/** A moment of a match as voice control sees it. */
export interface Moment {
  frame: MiniFrame;
  /** In the words the player sees. */
  seen: MiniDescription;
  /** The same with seats numbered, for the model. */
  told: MiniDescription;
}

/** Names for the model, which never learns who is playing. */
export const seatNames = (n: number) => Array.from({ length: n }, (_, i) => `Player ${i + 1}`);

/** Ranges this short are offered as separate choices. */
const SPREAD = 24;
/** Things of one group that go into the situation. */
const PER_GROUP = 24;

const namesOf = (w: MiniWords) => [w.label, ...(w.aliases ?? [])].map(plainWords).filter(Boolean);
const things = (d: MiniDescription) => {
  const at = new Map<number, MiniThing>();
  for (const g of d.groups)
    for (const t of g.things) if (t.target !== undefined) at.set(t.target, t);
  return at;
};
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const low = (t: string) => (/^[A-Z][a-z]/.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t);

/** Builds on the described label, where names are already filled in. */
function rangeLabel(a: MiniAction, n: number) {
  const span = `${a.min}–${a.max}`;
  return a.label.includes(span) ? cap(a.label.replace(span, `${n}`)) : `Choose ${n}`;
}

const entryLabel = (a: MiniAction, keys: string[]) => {
  const verb = a.label.split(' ')[0];
  const joined = keys.join(keys.every((k) => k.length === 1) ? '' : ' ');
  return `${/^[A-Z][a-z]+$/.test(verb) ? verb : 'Enter'} ${joined}`;
};

function entry(m: Moment, a: MiniAction, heard: string): Choice | null {
  const keys = a.keys ?? [];
  const got = spokenEntry(heard, { keys, min: a.min ?? 1, max: a.max ?? 1, once: a.once });
  if (!got) return null;
  const used = new Set<number>();
  const targets = got.map((k) => {
    let i = keys.findIndex((x, j) => x === k && !used.has(j));
    if (i < 0) i = keys.indexOf(k);
    used.add(i);
    return a.targets[i];
  });
  const move = miniInputMove(m.frame.shown, a, targets);
  return move
    ? {
        label: entryLabel(a, got),
        text: '',
        icon: a.icon ?? 'word',
        move,
        names: [],
        ...touch(m, a, targets, true),
      }
    : null;
}

function ranged(m: Moment, a: MiniAction, heard: string): Choice | null {
  const n = spokenNumber(heard);
  const move = n === null ? null : miniInputMove(m.frame.shown, a, n);
  return move
    ? { label: rangeLabel(a, n!), text: '', icon: a.icon ?? 'number', move, names: [] }
    : null;
}

/** The choice that answers an action waiting for a number or an entry. */
export const inputFor = (m: Moment, a: MiniAction, heard: string) =>
  a.kind === 'range' ? ranged(m, a, heard) : entry(m, a, heard);

/** What to say for an action waiting for input. */
export function inputHint(a: MiniAction): string {
  if (a.kind === 'range') return `Say a number from ${a.min} to ${a.max}`;
  const digits = a.keys?.every((k) => /^\d$/.test(k));
  const what = digits ? 'digits' : a.keys?.every((k) => k.length === 1) ? 'letters' : 'words';
  const n = a.min === a.max ? `${a.max}` : `${a.min} to ${a.max}`;
  return `Say ${n} ${what}`;
}

const takesInput = (a: MiniAction) => a.kind === 'enter' || a.kind === 'range' || a.kind === 'open';

/** An entry or a number said outright, which needs no model. */
export function directInput(m: Moment, heard: string): Choice | null {
  const acts = m.seen.actions;
  const alone = acts.every(takesInput);
  const bare = plainWords(heard).replace(/^(please |try |guess |enter |choose |bid |bet )/, '');
  const onlyNumber = /^[\d ]+$/.test(bare);
  for (const a of acts) {
    if (a.kind === 'enter') {
      const digits = a.keys?.every((k) => /^\d$/.test(k));
      if (!alone && !(digits && onlyNumber)) continue;
      const c = entry(m, a, heard);
      if (c) return c;
    } else if (a.kind === 'range' && (alone || /^\d+$/.test(bare))) {
      const c = ranged(m, a, heard);
      if (c) return c;
    }
  }
  return null;
}

/** Whether every action here takes typed input. */
export const onlyInput = (m: Moment): MiniAction | null =>
  m.seen.actions.every(takesInput) ? (m.seen.actions.find((a) => a.kind !== 'open') ?? null) : null;

const SQUARE = /^[a-z]\d{1,2}$/i;

/** Makes labels worked out from a board read better, such as "Pawn to e4". */
function tidy(a: MiniAction): { label: string; long?: string } {
  if (!a.guessed) return { label: a.label };
  const label = a.label.replace(/, empty(?=$|, then |:)/g, '');
  const m = /^Move ([a-z]\d{1,2}), ([^,]+?)(?:, [^,]*?)*? to (.+)$/i.exec(label);
  if (!m || a.targets.length !== 2) return { label };
  const [, from, what, rest] = m;
  const [head, ...tail] = rest.split(': ');
  const [to, ...there] = head.split(', ');
  if (!SQUARE.test(to)) return { label };
  const piece = cap(what.replace(/^(white|black) /i, ''));
  const end = [to.toLowerCase(), ...tail].join(': ');
  const at = from.toLowerCase();
  return there.length
    ? { label: `${piece} takes ${end}`, long: `${piece} takes ${end} from ${at}` }
    : { label: `${piece} to ${end}`, long: `${piece} to ${end} from ${at}` };
}

const spreads = (a: MiniAction) => (a.max! - a.min!) / (a.step || 1) < SPREAD;

function one(m: Moment, a: MiniAction, t: MiniAction, label = a.label): Choice[] {
  const icon = a.icon ?? 'choose';
  const base = { icon, names: namesOf(a), ...touch(m, a, a.kind === 'pick' ? [] : a.targets) };
  const text = describeChoice(t);
  switch (a.kind) {
    case 'open':
      return [];
    case 'move':
      return [{ ...base, label, text, move: a.move, final: isFinal(a.label) }];
    case 'enter':
      return [{ ...base, label: a.label, text, next: { ask: a } }];
    case 'range': {
      if (!spreads(a)) return [{ ...base, label: a.label, text, next: { ask: a } }];
      const out: Choice[] = [];
      for (let n = a.min!; n <= a.max!; n += a.step || 1) {
        const move = miniInputMove(m.frame.shown, a, n);
        const label = rangeLabel(a, n);
        if (move)
          out.push({
            icon,
            label,
            move,
            text: describeChoice({ label: rangeLabel(t, n), about: t.about, aliases: t.aliases }),
            names: [plainWords(label), `${n}`],
          });
      }
      return out;
    }
    case 'pick':
      return a.max === 1
        ? picking(m, a, [])
        : [{ ...base, label: a.label, text, next: { pick: a, picked: [] } }];
  }
}

const apart = (out: Choice[]) => {
  const labels = distinctLabels(out.map((c) => ({ label: c.label })));
  return out.map((c, i) => (labels[i] === c.label ? c : { ...c, label: labels[i] }));
};

/** Choices while picking several things: each thing left, and finishing. */
export const pickChoices = (m: Moment, a: MiniAction, picked: number[]): Choice[] =>
  apart(picking(m, a, picked));

function picking(m: Moment, a: MiniAction, picked: number[]): Choice[] {
  const seen = things(m.seen);
  const told = things(m.told);
  const icon = a.icon ?? 'choose';
  const single = a.max === 1;
  const verb = a.label.replace(/[:.]$/, '');
  const toldVerb = (m.told.actions[m.seen.actions.indexOf(a)] ?? a).label.replace(/[:.]$/, '');
  const out: Choice[] = [];
  if (!single && picked.length >= (a.min ?? 0)) {
    const move = miniInputMove(m.frame.shown, a, picked);
    const what = picked.map((t) => seen.get(t)?.label ?? '').join(', ');
    const label = what ? `${verb}: ${what}` : verb;
    if (move)
      out.push({
        label,
        text: describeChoice({
          label: 'Finish choosing',
          about: [picked.map((t) => told.get(t)?.label ?? '').join(', ') || 'nothing chosen'],
        }),
        icon,
        move,
        final: isFinal(verb),
        names: ['done', 'finish', 'finished', "that's all", 'submit', plainWords(verb)],
        ...touch(m, a, picked, true),
      });
  }
  if (picked.length >= (a.max ?? 1)) return out;
  for (const t of a.targets) {
    const x = seen.get(t);
    if (!x || picked.includes(t)) continue;
    const w = told.get(t) ?? x;
    const label = single ? `${verb}: ${x.label}` : `Choose ${low(x.label)}`;
    const text = describeChoice({ ...w, label: `${toldVerb}: ${w.label}` });
    const names = [plainWords(label), ...namesOf(x)];
    const at = touch(m, a, [t]);
    if (single) {
      const move = miniInputMove(m.frame.shown, a, [t]);
      if (move) out.push({ label, text, icon, move, names, final: isFinal(verb), ...at });
    } else out.push({ label, text, icon, names, next: { pick: a, picked: [...picked, t] }, ...at });
  }
  return out;
}

/** Every choice of a moment. */
export function choicesOf(m: Moment): Choice[] {
  const told = things(m.told);
  const labels = m.seen.actions.map(tidy);
  const count = new Map<string, number>();
  for (const { label } of labels) count.set(label, (count.get(label) ?? 0) + 1);
  const out = m.seen.actions.flatMap((a, i) => {
    // Two pieces that can reach one square are told apart by where they start.
    const { label, long } = labels[i];
    const t = m.told.actions[i] ?? a;
    // A target's other names help find the move that uses it.
    const also = a.kind === 'move' ? a.targets.flatMap((x) => told.get(x)?.aliases ?? []) : [];
    const fresh = also.filter((x) => !t.aliases?.includes(x));
    return one(
      m,
      a,
      fresh.length ? { ...t, aliases: [...(t.aliases ?? []), ...fresh] } : t,
      long && count.get(label)! > 1 ? long : label,
    );
  });
  return apart(out);
}

/** The one choice named exactly, or null. */
export function exactChoice(list: readonly Choice[], heard: string): Choice | null {
  const h = plainWords(heard).replace(/ please$/, '');
  const hits = list.filter((c) => c.names.includes(h) || plainWords(c.label) === h);
  return hits.length === 1 ? hits[0] : null;
}

/** At most as many choices as one question holds, those sharing words with `heard` first. */
export function within(list: readonly Choice[], heard: string): Choice[] {
  if (list.length <= VOICE_LIMITS.choices) return [...list];
  const said = new Set(plainWords(heard).split(' '));
  return list
    .map((c, i) => ({
      c,
      i,
      n: new Set(
        plainWords(c.text)
          .split(' ')
          .filter((w) => said.has(w)),
      ).size,
    }))
    .sort((x, y) => y.n - x.n || x.i - y.i)
    .slice(0, VOICE_LIMITS.choices)
    .sort((x, y) => x.i - y.i)
    .map((x) => x.c);
}

/** The position in a few sentences, for the model. */
export function situationOf({ told }: Moment): string {
  const parts = [told.status.split(' · ').join('. ')];
  const sides = told.sides.filter((s) => s.about?.length);
  if (sides.length) parts.push(sides.map((s) => `${s.label}: ${s.about!.join(', ')}`).join('; '));
  for (const g of told.groups) {
    if (g.kind === 'keys' || g.kind === 'choices') continue;
    const board = g.kind === 'grid' || g.kind === 'track';
    const list = g.things.filter((t) => !board || !/\bempty$/.test(t.label));
    if (!list.length || list.length > PER_GROUP) continue;
    parts.push(`${g.label}: ${list.map((t) => t.label).join(', ')}`);
  }
  return parts.join('. ').slice(0, VOICE_LIMITS.situation);
}

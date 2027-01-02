// Understands commands for crowded tables and maps.
import { tableTargets } from 'zolvery/locate';
import type { Json, MiniAction } from 'zolvery/runtime';
import { fixedCommand, inDigits, VOICE_LIMITS } from 'zolvery/voice';
import type { Choice, Moment } from '../choices';
import { type Command, type Mention, readCommand, type TableCue, verbOf } from './table-words';
import type { AreaReading, AreaStep, Hearing, VoiceArea } from './types';

interface Play {
  c: Choice;
  /** The things it touches, in order. */
  on: number[];
  verb?: string;
}

interface Takes {
  verbs?: string[];
  least?: number;
  rest?: boolean;
  ask?: string;
}

interface Board {
  cue: TableCue;
  targets: number[];
  by: Map<number, number>;
  answers: { a: MiniAction; takes: Takes }[];
}

interface Held {
  /** The thing the move starts from. */
  from?: number[];
  verb?: string;
  /** The answer waiting for its things. */
  answer?: MiniAction;
  /** Moves offered when the words fit too many. */
  among?: Choice[];
}

const cueOf = (m: Moment, c?: unknown): TableCue | null => {
  const cue = (c ?? m.seen.cues?.table) as TableCue | undefined;
  return cue && Array.isArray(cue.things) ? cue : null;
};

const boards = new WeakMap<Moment, Board>();
function boardOf(m: Moment, cue: TableCue): Board {
  const had = boards.get(m);
  if (had?.cue === cue) return had;
  const targets = tableTargets(m.frame.shown, cue);
  const b: Board = {
    cue,
    targets,
    by: new Map(targets.map((t, i) => [t, i])),
    answers: m.seen.actions
      .filter((a) => a.kind === 'answer' && a.answer?.reader === 'table')
      .map((a) => ({ a, takes: (a.answer!.data ?? {}) as Takes })),
  };
  boards.set(m, b);
  return b;
}

function playsOf(b: Board, list: readonly Choice[]): Play[] {
  const out: Play[] = [];
  for (const c of list) {
    const t = c.touch;
    if (!c.move || !t?.targets.length) continue;
    const on = t.targets.map((x) => b.by.get(x));
    if (on.some((x) => x === undefined)) continue;
    out.push({ c, on: on as number[], verb: verbOf(b.cue, t.a.label) });
  }
  return out;
}

const fits = (m: Mention, i: number) => m.of.includes(i);

/** Turns mentions of two ends into the road between them. */
function joined(b: Board, said: Mention[]): Mention[] | null {
  const roads = b.cue.things.flatMap((t, i) => (t.ends ? [i] : []));
  if (!roads.length) return said;
  const isRoad = (m: Mention) => m.of.some((i) => b.cue.things[i].ends);
  const road = (p: Mention, q: Mention): Mention | null => {
    const of = roads.filter((i) => {
      const [x, y] = b.cue.things[i].ends!;
      return (fits(p, x) && fits(q, y)) || (fits(p, y) && fits(q, x));
    });
    return of.length ? { of, ...(p.near || q.near ? { near: true } : {}) } : null;
  };
  const out: Mention[] = [];
  let last: Mention | null = null;
  // A road already chosen lends its ends to "then on to C".
  const held = roads.find((i) => b.cue.things[i].on);
  for (let k = 0; k < said.length; k++) {
    const m = said[k];
    if (isRoad(m)) {
      out.push(m);
      last = null;
      continue;
    }
    const next = said[k + 1];
    if (next && !isRoad(next)) {
      const r = road(m, next);
      if (r) {
        out.push(r);
        last = next;
        k++;
        continue;
      }
    }
    const before: Mention | null =
      last ??
      (held !== undefined && said.length === 1 ? { of: [...b.cue.things[held].ends!] } : null);
    const r = before && road(before, m);
    if (!r) return null;
    out.push(r);
    last = m;
  }
  return out;
}

/** Whether `said` names every thing `p` touches. */
function covers(b: Board, p: Play, said: Mention[]): boolean {
  if (said.length !== p.on.length) return false;
  if (said.every((m, k) => fits(m, p.on[k]))) return true;
  if ((b.cue.pairs || p.c.touch?.set) && said.length <= 6) {
    const left = [...p.on];
    return [...said]
      .sort((x, y) => x.of.length - y.of.length)
      .every((m) => {
        const k = left.findIndex((i) => fits(m, i));
        if (k < 0) return false;
        left.splice(k, 1);
        return true;
      });
  }
  return false;
}

const value = (cmd: { verb?: string; said: Mention[] }): Json => ({
  ...(cmd.verb ? { verb: cmd.verb } : {}),
  said: cmd.said.map((m) => ({
    of: m.of,
    ...(m.count ? { count: m.count } : {}),
    ...(m.many ? { many: true } : {}),
    ...(m.to ? { to: true } : {}),
    ...(m.rank ? { rank: m.rank } : {}),
    ...(m.suit ? { suit: m.suit } : {}),
  })),
});

function step(
  b: Board,
  m: Moment,
  among: Choice[],
  hint: string,
  state: Held,
  at?: number,
): Choice {
  const first = among[0];
  const a = first?.touch?.a ?? state.answer;
  return {
    label: hint,
    text: '',
    icon: first?.icon ?? 'choose',
    names: [],
    next: { area: { area: 'table', hint, among, state } },
    ...(at !== undefined && a ? { touch: { m, a, targets: [b.targets[at]], set: true } } : {}),
  };
}

/** One move, a question among a few, or a step that narrows many. */
function settle(b: Board, m: Moment, plays: Play[], verb?: string): AreaReading | null {
  if (!plays.length) return null;
  if (plays.length === 1) return { go: plays[0].c };
  const list = plays.map((p) => p.c);
  if (list.length <= VOICE_LIMITS.options) return { ask: list };
  return {
    go: step(b, m, list, 'Which one? Say its number or where it is', { among: list, verb }),
  };
}

/** Of several moves between the same holders, the one that takes the most. */
function longest(b: Board, plays: Play[], said: Mention[]): Play[] {
  if (plays.length < 2 || !said[0]?.whole) return plays;
  const holder = (i: number) => b.cue.things[i].in ?? i;
  const key = (p: Play) => p.on.map(holder).join();
  if (!plays.every((p) => key(p) === key(plays[0]))) return plays;
  // Things in a holder are listed from the one that carries the most.
  return [plays.reduce((x, y) => (y.on[0] < x.on[0] ? y : x))];
}

function read(b: Board, m: Moment, list: readonly Choice[], cmd: Command): AreaReading | null {
  const { cue } = b;
  const { verb } = cmd;
  const answer = (a: MiniAction, said = cmd.said): AreaReading => ({
    answer: a,
    value: value({ verb, said }),
  });

  for (const { a, takes } of b.answers) {
    if (verb && takes.verbs?.includes(verb)) {
      if (cmd.said.length) return answer(a);
      return takes.ask ? { go: step(b, m, [], takes.ask, { answer: a, verb }) } : null;
    }
    if (!verb && takes.least !== undefined && cmd.said.length) {
      const n = cmd.said.reduce((s, x) => s + (x.count ?? (x.many ? 2 : 1)), 0);
      if (n >= takes.least) return answer(a);
    }
  }
  if (!cmd.said.length) return null;

  const said = joined(b, cmd.said);
  if (!said) return null;
  let plays = playsOf(b, list);
  if (verb) plays = plays.filter((p) => p.verb === verb);

  let whole = plays.filter((p) => covers(b, p, said));
  if (!whole.length && said.length === 2 && cue.either)
    whole = plays.filter((p) => covers(b, p, [said[1], said[0]]));
  if (!whole.length && said.length === 2) {
    // Naming the thing already chosen beside another means the move on that other.
    for (const k of [0, 1])
      if (said[k].of.length === 1 && cue.things[said[k].of[0]].on) {
        whole = plays.filter((p) => covers(b, p, [said[1 - k]]));
        if (whole.length) break;
      }
  }
  if (whole.length) return settle(b, m, longest(b, whole, said), verb);

  if (said.length === 1) {
    const [one] = said;
    const twos = plays.filter((p) => p.on.length === 2);
    if (cue.pairs) {
      const both = twos.filter((p) => fits(one, p.on[0]) && fits(one, p.on[1]));
      if (both.length && (one.count === undefined || one.count === 2))
        return settle(b, m, both, verb);
    }
    const starts = one.to
      ? []
      : twos.filter((p) => fits(one, p.on[0]) || (cue.pairs && fits(one, p.on[1])));
    const ends = cue.pairs ? [] : twos.filter((p) => fits(one, p.on[1]));
    const chosen = ends.filter((p) => cue.things[p.on[0]].on);
    if (chosen.length && (one.to || !starts.length || verb)) return settle(b, m, chosen, verb);
    if (ends.length && !starts.length) return settle(b, m, ends, verb);
    if (starts.length) {
      const here = (p: Play) => (fits(one, p.on[0]) ? p.on[0] : p.on[1]);
      if (starts.length === 1 && !cue.pairs && !one.whole) return { go: starts[0].c };
      const from = [...new Set(starts.map(here))];
      const among = starts.map((p) => p.c);
      return {
        go: step(
          b,
          m,
          among,
          cue.ask ?? 'Where to?',
          { from, verb, among },
          from.length === 1 ? from[0] : undefined,
        ),
      };
    }
    if (chosen.length) return settle(b, m, chosen, verb);
    return null;
  }

  // "A to B then C": the first move now and the rest after it.
  if (cue.chain) {
    for (let k = Math.min(2, said.length - 1); k >= 1; k--) {
      const head = plays.filter((p) => covers(b, p, said.slice(0, k)));
      if (head.length !== 1) continue;
      const tail = said.slice(k);
      if (tail.some((x) => x.of.length !== 1)) break;
      const words = tail.map((x) => nameFor(cue, x.of[0]));
      if (words.some((x) => !x)) break;
      const lead =
        k === 2 && !cue.things[head[0].on[0]].ends ? `${nameFor(cue, head[0].on[1])} to ` : '';
      // biome-ignore lint/suspicious/noThenProperty: Choice names its follow-up words `then`
      return { go: { ...head[0].c, then: lead + words.join(' then ') } };
    }
  }
  return null;
}

/** Words that name one thing and no other. */
function nameFor(cue: TableCue, i: number): string {
  const t = cue.things[i];
  if (t.ends) return `${nameFor(cue, t.ends[0])} to ${nameFor(cue, t.ends[1])}`;
  if (t.n !== undefined) return `number ${t.n}`;
  return t.name ?? '';
}

function follow(s: AreaStep, h: Hearing): AreaReading | null {
  const cue = cueOf(h.m, h.cues);
  if (!cue) return null;
  const b = boardOf(h.m, cue);
  const held = (s.state ?? {}) as Held;
  if (held.answer) {
    const cmd = readCommand(cue, h.heard);
    if (!cmd?.said.length) return null;
    return { answer: held.answer, value: value({ verb: cmd.verb ?? held.verb, said: cmd.said }) };
  }
  const plays = playsOf(b, s.among);
  const from = held.from;
  const goals = [
    ...new Set(plays.flatMap((p) => (from ? p.on.filter((i) => !from.includes(i)) : p.on))),
  ];
  const cmd = readCommand(cue, h.heard, goals.length ? goals : plays.flatMap((p) => p.on));
  if (!cmd?.said.length) return null;
  const said = joined(b, cmd.said);
  if (!said) return null;
  let hit = plays.filter((p) => covers(b, p, said));
  if (!hit.length && said.length === 1)
    hit = plays.filter((p) =>
      p.on.some((i) => fits(said[0], i) && (!from?.includes(i) || from.length > 1)),
    );
  if (!hit.length) {
    // A move too rare to list is still understood from here.
    const rest = b.answers.find((x) => x.takes.rest);
    if (!rest || !from || said.length !== 1 || said[0].near) return null;
    return { answer: rest.a, value: value({ verb: held.verb, said: [{ of: from }, said[0]] }) };
  }
  return settle(b, h.m, longest(b, hit, said), held.verb);
}

/** Most choices sent to the model from a crowded table. */
const SHORT = 40;

const restOnly = (a: MiniAction | undefined) => {
  const t = a?.answer?.reader === 'table' ? (a.answer.data as Takes | undefined) : undefined;
  return !!t?.rest && !t.verbs?.length;
};

export const table: VoiceArea = {
  name: 'table',
  choices(m, list, c) {
    // An answer that only catches leftovers has nothing to offer by name.
    if (!cueOf(m, c)) return list;
    const kept = list.filter((x) => !(x.next && 'ask' in x.next && restOnly(x.next.ask)));
    return kept.length ? kept : list;
  },
  read(h) {
    const cue = cueOf(h.m, h.cues);
    if (!cue || fixedCommand(h.heard)) return null;
    const cmd = readCommand(cue, h.heard);
    return cmd ? read(boardOf(h.m, cue), h.m, h.list, cmd) : null;
  },
  follow,
  value(heard, a, m, asked) {
    const cue = cueOf(m);
    const takes = (a.answer?.data ?? {}) as Takes;
    if (!cue || (!asked && !takes.rest)) return null;
    const cmd = readCommand(cue, heard);
    // A name only guessed at is left to the model.
    if (!cmd?.said.length || (!asked && cmd.said.some((x) => x.near))) return null;
    return value({ verb: cmd.verb ?? (asked ? takes.verbs?.[0] : undefined), said: cmd.said });
  },
  shortlist(list, heard, m) {
    const cue = cueOf(m);
    if (!cue || list.length <= SHORT) return null;
    const said = new Set(inDigits(heard).filter((w) => w.length > 2 || /\d/.test(w)));
    const scored = list.map((c, i) => ({
      c,
      i,
      n: c.touch?.targets.length ? new Set(inDigits(c.text).filter((w) => said.has(w))).size : 100,
    }));
    return scored
      .sort((x, y) => y.n - x.n || x.i - y.i)
      .slice(0, SHORT)
      .sort((x, y) => x.i - y.i)
      .map((x) => x.c);
  },
};

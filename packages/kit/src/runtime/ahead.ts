// Works out the answers a turn will ask for in one sandbox run. Hosts then
// make their usual calls, and whatever wasn't worked out runs on its own.
import type { Json, Move, Seat } from '../api';
import { check, isInt, isObject } from './check';
import { LIMITS, type LoggedMove, type Match, type MatchConfig, type Operation } from './protocol';
import type { Rules } from './rules';

/** A turn about to be played. */
export interface TurnPlan {
  /** Starts a match, or goes on from `match`, first playing `move` when given. */
  start?: MatchConfig;
  match?: Match;
  move?: LoggedMove;
  /** Most bot moves to follow, as `playBots` plays them. */
  bots?: number;
  /** Whose views of where the turn ends. */
  seats?: readonly (Seat | null)[];
  /** Views only the first of `seats` that may act, or else this one. */
  one?: Seat | null;
  /** Also views up to this many of the states passed through on the way. */
  between?: number;
  /** Works out entries when the match ends. */
  entries?: boolean;
}

export interface PreparedView {
  match: Match;
  seat: Seat | null;
  state: Json;
}

/** Rules that answer a turn's calls from what one run worked out. */
export interface PreparedRules extends Rules {
  readonly seen?: readonly PreparedView[];
}

/** The rules each `ahead` was made for. */
const owners = new WeakMap<NonNullable<Rules['ahead']>, PreparedRules>();

/**
 * Prepares the calls of a turn. Rules that can't batch come back unchanged, as
 * do copies that replaced `call`. Copies keep whatever else they replaced.
 */
export async function prepareTurn(rules: Rules, plan: TurnPlan): Promise<PreparedRules> {
  const owner = rules.ahead && owners.get(rules.ahead);
  if (!owner || owner.call !== rules.call) return rules;
  const ready = await owner.ahead!(plan);
  if (ready === owner) return rules;
  if (owner === rules) return ready;
  const out = { ...rules, call: ready.call, ahead: ready.ahead, seen: ready.seen };
  if (open.has(ready)) open.add(out);
  return out;
}

/** Rules known to show every seat the state as it is. */
const open = new WeakSet<Rules>();

/** What `seat` sees of `match`. `hasView` is the manifest's, when known. */
export async function stateSeen(
  rules: Rules,
  match: Match,
  seat: Seat | null,
  hasView?: boolean,
): Promise<Json> {
  return hasView === false || open.has(rules) ? match.state : rules.call('view', { match, seat });
}

/** Thins `list` to at most `most`, keeping the last. */
export function thinSteps<T>(list: readonly T[], most: number): T[] {
  const every = Math.ceil(list.length / most);
  return list.filter((_, i) => (list.length - 1 - i) % every === 0);
}

const MOST = 50;
/** Characters of answers one run gathers before it leaves the rest. */
const CHARS = 512 * 1024;
/** Turns played one call at a time after even a short run was too much. */
const REST = 20;

// Runs inside the sandbox. Each call gets its own copy, as separate runs do.
// Stops at the first failure and leaves the host to meet it alone.
export const AHEAD = `(function (run, op, input, plan) {
  var out = { steps: [], views: [] };
  var used = 0;
  var text = function (v) { return JSON.stringify(v); };
  var ask = function (o, i) { var r = run(o, i); return r && r.ok === true ? r : null; };
  var at = function (m, more) { var i = more || {}; i.match = JSON.parse(m); return i; };
  var now;
  var m;
  if (op === 'bot') m = input.match;
  else {
    var first = run(op, input);
    out.first = first;
    if (!first || first.ok !== true) return out;
    m = op === 'start' ? first.value : first.value.ok === true ? first.value.match : null;
    if (!m) return out;
  }
  try {
    now = text(m);
    m = JSON.parse(now);
    var passed = [now];
    var answered = plan.answered;
    var has = function (list, s) { return list.indexOf(s) >= 0; };
    // Chooses bots as playBots does. A wrong guess only costs a separate run.
    var i = 0;
    for (; !m.result; i++) {
      if (m.turn.length < 2 || m.turn.every(function (s) { return has(answered, s); })) answered = [];
      var seat = undefined;
      for (var k = 0; k < m.turn.length; k++) {
        var s = m.turn[k];
        if (!has(answered, s) && m.seats[s].bot) { seat = s; break; }
      }
      if (seat === undefined) break;
      if (i >= plan.bots || used > plan.chars) {
        if (i > 0 && i < plan.left) out.more = answered;
        break;
      }
      var b = ask('bot', at(now, { seat: seat }));
      if (!b) { out.stuck = true; break; }
      if (!b.value) { out.idle = seat; break; }
      var move = text(b.value);
      var r = ask('move', at(now, { seat: seat, move: JSON.parse(move) }));
      if (!r || r.value.ok !== true) { out.stuck = true; break; }
      now = text(r.value.match);
      m = JSON.parse(now);
      var part = { cursor: m.cursor, state: m.state, turn: m.turn, result: m.result };
      if (m.group) part.hold = m.hold;
      used += text(part).length + move.length;
      out.steps.push([seat, JSON.parse(move), part]);
      passed.push(now);
      if (m.turn.length > 1 && has(m.turn, seat)) answered.push(seat);
    }
    if (out.more || out.stuck) return out;
    if (plan.entries && m.result) {
      var e = ask('entries', at(now));
      if (e) out.entries = JSON.parse(text(e.value));
    }
    var seats = plan.seats;
    if (!seats.length) return out;
    if (plan.ask) {
      var d = ask('describe', {});
      if (d && d.value.hasView === false) { out.open = true; return out; }
    }
    if (plan.one !== undefined) {
      var able = m.turn.filter(function (s) { return has(seats, s); });
      seats = [able.length ? able[0] : plan.one];
    }
    var last = passed.length - 1;
    var look = function (j) {
      for (var n = 0; n < seats.length; n++) {
        var v = ask('view', at(passed[j], { seat: seats[n] }));
        if (!v) return;
        var t = text(v.value);
        used += t.length;
        out.views.push([j, seats[n], JSON.parse(t)]);
      }
    };
    look(last);
    if (plan.between > 0 && last > 0) {
      var every = Math.ceil(last / plan.between);
      for (var j = (last - 1) % every; j < last && used <= plan.chars; j += every) look(j);
    }
  } catch (err) {
    out.views = [];
    delete out.entries;
    delete out.more;
  }
  return out;
})`;

/** Whether `b` is `a`, perhaps with fewer seats in its turn. */
function same(a: Match, b: Match) {
  if (a === b) return true;
  if (a.seq !== b.seq || a.state !== b.state) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof Match>;
  for (const k of keys) if (k !== 'turn' && a[k] !== b[k]) return false;
  return true;
}

const json = (v: unknown) => JSON.stringify(v);

interface Point {
  match: Match;
  /** The bot asked here and its move. */
  bot?: { seat: Seat; move: Move | null };
  /** The move played from here and what followed. */
  next?: { seat: Seat; move: string; step: unknown };
  views: Map<Seat | null, Json>;
  entries?: unknown;
  /** Bots that had answered, when the run stopped short here. */
  more?: Seat[];
  /** A run already looked for bots to play from here. */
  done?: boolean;
}

export interface Batching {
  run(args: unknown[]): unknown;
  guard(op: Operation, value: any, input: any): any;
  /** The content a refused start asked for, or undefined. */
  content(reply: unknown): Promise<{ content: Json } | undefined>;
}

const owes = (m: Match) => !m.result && m.turn.some((s) => m.seats[s]?.bot);

/** Adds `ahead` to `base`. */
export function batchAhead(base: Rules, { run, guard, content }: Batching) {
  let most = MOST;
  let rest = 0;
  let off = false;
  let asked = false;
  /** About how many bot moves a long turn of this game has. */
  let usual = 8;

  base.ahead = async (plan) => {
    const { start, match, move } = plan;
    const bots = Math.min(plan.bots ?? 0, 10_000);
    const seats = open.has(base) ? [] : [...new Set(plan.seats ?? [])].slice(0, LIMITS.seats);
    const lineup = start?.seats ?? match?.seats ?? [];
    const follows = bots > 0 && lineup.some((s) => s.bot) && (!!start || !!move || owes(match!));
    if (off || (!start && !match)) return base;
    if (!follows && !((start || move) && (seats.length || plan.entries))) return base;
    if (rest > 0) {
      rest--;
      return base;
    }

    const points: Point[] = [];
    const seen: PreparedView[] = [];
    let started: Match | undefined;
    let played = 0;

    const point = (m: Match) => {
      const p: Point = { match: m, views: new Map() };
      points.push(p);
      return p;
    };

    /** Runs one batch. Answers whether it gave anything. */
    async function gather(op: Operation, input: any, from: Point | null): Promise<boolean> {
      const left = follows ? bots - played : 0;
      const wire = {
        bots: Math.min(left, most),
        left,
        answered: from?.more ?? [],
        seats,
        one: plan.one,
        between: from?.more ? 0 : (plan.between ?? 0),
        entries: !!plan.entries,
        ask: !asked && seats.length > 0,
        chars: CHARS,
      };
      if (from) from.more = undefined;
      let out: any;
      try {
        out = await run([op, input, wire]);
        if (op === 'start' && isObject(out) && Array.isArray(out.steps)) {
          // A failure to load is left for the single call to report.
          const more = await content(out.first).catch(() => null);
          if (more === null) return false;
          if (more) out = await run([op, { ...input, ...more }, wire]);
        }
      } catch (e) {
        const kind = (e as { kind?: string } | null)?.kind;
        if (kind === 'busy') throw e;
        if (kind === 'budget' || kind === 'memory' || kind === 'size') {
          // Fewer bot moves at a time from now on, or none together for a while.
          const fewer = Math.floor(Math.min(wire.bots, usual) / 2);
          if (fewer >= 1 && wire.bots > 1 && usual > 1) most = fewer;
          else rest = REST;
        } else if (kind !== 'engine') off = true;
        return false;
      }
      if (!isObject(out) || !Array.isArray(out.steps) || !Array.isArray(out.views)) {
        // An executor that ignores the wrapper may still have answered the first call.
        off = true;
        if (op === 'bot' || !isObject(out) || out.ok !== true) return false;
        out = { first: out, steps: [], views: [] };
      }
      const here: Point[] = [];
      try {
        let p = from;
        if (op !== 'bot') {
          check(isObject(out.first) && out.first.ok === true, 'No answer');
          const value = guard(op, out.first.value, input);
          if (op === 'start') {
            started = value;
            p = point(value);
          } else {
            p!.next = { seat: input.seat, move: json(input.move), step: value };
            if (!value.ok) return true;
            p = point(value.match);
          }
        }
        here.push(p!);
        check(out.steps.length <= wire.bots, 'Too many steps');
        for (const [seat, raw, after] of out.steps) {
          const m = p!.match;
          check(isInt(seat, 0, m.seats.length - 1) && m.seats[seat].bot, 'Not a bot');
          check(m.turn.includes(seat) && !m.result, 'Not its turn');
          const chosen = guard('bot', raw, { match: m, seat });
          check(chosen, 'No move');
          const step = guard('move', { ok: true, match: after }, { match: m, seat, move: chosen });
          p!.bot = { seat, move: chosen };
          p!.next = { seat, move: json(chosen), step };
          p = point(step.match);
          here.push(p);
          played++;
        }
        const end = p!;
        if (out.steps.length) usual = Math.max(out.steps.length, Math.ceil(usual / 2));
        if (bots > 0) end.done = true;
        if (Array.isArray(out.more) && out.steps.length) {
          end.more = out.more.filter((s: unknown) => isInt(s, 0, LIMITS.seats));
          return true;
        }
        if (isInt(out.idle, 0, end.match.seats.length - 1))
          end.bot = { seat: out.idle, move: null };
        if (out.open === true) {
          asked = true;
          open.add(base);
          open.add(ready);
        } else if (wire.ask && out.views.length) asked = true;
        for (const [j, seat, raw] of out.views.slice(0, (wire.bots + 1) * seats.length)) {
          check(isInt(j, 0, here.length - 1) && seats.includes(seat), 'Invalid view');
          const q = here[j];
          const state = guard('view', raw, { match: q.match, seat });
          q.views.set(seat, state);
          seen.push({ match: q.match, seat, state });
        }
        if (wire.entries && out.entries !== undefined && end.match.result)
          end.entries = guard('entries', out.entries, { match: end.match });
      } catch {
        // Whatever is missing runs on its own and reports its own failure.
      }
      return !!started || !!points[0]?.next || !!points[0]?.bot;
    }

    const find = (m: Match) => points.find((p) => same(p.match, m));

    const ready: PreparedRules = {
      ...base,
      seen,
      ahead: async (next) => {
        const p = next.match && !next.move ? find(next.match) : undefined;
        return p && (p.bot || p.done) ? ready : base.ahead!(next);
      },
      async call(op, input) {
        const i = input as any;
        if (op === 'start') {
          if (started && (i === start || json(i) === json(start))) return started as any;
          return base.call(op, input);
        }
        const p = i?.match ? find(i.match) : undefined;
        if (p) {
          const acts = i.match.turn?.includes(i.seat);
          if (op === 'bot' && acts && i.strength === undefined) {
            if (!p.bot && p.more && played < bots) await gather('bot', { match: p.match }, p);
            if (p.bot?.seat === i.seat) return p.bot!.move as any;
          } else if (op === 'move' && p.next && p.next.seat === i.seat) {
            const { step, move: was } = p.next;
            if (was === json(i.move) && (acts || i.match.turn === p.match.turn)) return step as any;
          } else if (op === 'view' && p.views.has(i.seat)) return p.views.get(i.seat) as any;
          else if (op === 'entries' && p.entries !== undefined) return p.entries as any;
        }
        return base.call(op, input);
      },
    };
    if (open.has(base)) open.add(ready);

    const ok = start
      ? await gather('start', start, null)
      : move
        ? await gather('move', { match, seat: move.seat, move: move.move }, point(match!))
        : await gather('bot', { match }, point(match!));
    owners.set(ready.ahead!, ready);
    return ok ? ready : base;
  };
  owners.set(base.ahead, base);
}

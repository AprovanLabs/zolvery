// Small validators shared by the engine and its host. No Date, so they run in the sandbox.
import type {
  CoopOutcome,
  Json,
  Move,
  Period,
  Result,
  Seat,
  Setting,
  Settings,
  SettingValue,
} from '../api';
import { CARRY_ON, LIMITS } from './protocol';

export function fail(message: string): never {
  throw new Error(message);
}

export function check(ok: unknown, message: string): asserts ok {
  if (!ok) fail(message);
}

export const isObject = (v: unknown): v is Record<string, any> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export const isInt = (v: unknown, min: number, max: number): v is number =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

export const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export const isText = (v: unknown, max: number): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= max;

export const isId = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-zA-Z][\w-]{0,39}$/.test(v);

export const own = (o: object, key: string) => Object.hasOwn(o, key);

export function isDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  return y >= 1970 && d >= 1 && d <= (days ?? 0);
}

/** A detached JSON copy, refused when larger than `max` characters. */
export function copy<T = Json>(value: unknown, what: string, max: number = LIMITS.stateBytes): T {
  const json = JSON.stringify(value);
  check(json !== undefined, `${what} must be plain data`);
  check(json.length <= max, `${what} is too large`);
  return JSON.parse(json);
}

export function checkMove(move: unknown): Move {
  check(
    Array.isArray(move) && move.length >= 1 && move.length <= 2 && isId(move[0]),
    'A move is [name] or [name, args]',
  );
  return copy<Move>(move, 'The move', LIMITS.moveBytes);
}

/** Whether a move is the reserved one by which a waiting seat carries on. */
export const isCarryOn = (move: unknown): move is Move =>
  Array.isArray(move) && move.length === 1 && move[0] === CARRY_ON;

/** Reads a move already played or authorized, which may be the reserved `CARRY_ON`. */
export const checkPlayed = (move: unknown): Move =>
  isCarryOn(move) ? [CARRY_ON] : checkMove(move);

/** A detached copy of a vote board's example entries. */
export function checkExamples(value: unknown): Json[] {
  check(
    Array.isArray(value) && value.length <= LIMITS.examples,
    `A board has at most ${LIMITS.examples} examples`,
  );
  return value.map((e) => {
    check(e != null, 'An example must have content');
    return copy(e, 'The example', LIMITS.moveBytes);
  });
}

export function checkSeats(value: unknown, seats: number, what: string): Seat[] {
  check(Array.isArray(value), `${what} must be a list of seats`);
  const list = value as unknown[];
  check(
    list.every((s) => isInt(s, 0, seats - 1)) && new Set(list).size === list.length,
    `${what} names an invalid seat`,
  );
  return list.slice() as Seat[];
}

const COOP: readonly CoopOutcome[] = ['won', 'lost', 'done'];

/** `coop` marks the result of a cooperative game that left `coop` out. */
export function checkResult(value: unknown, seats: number, coop = false): Result | null {
  if (value === null || value === undefined) return null;
  check(isObject(value), 'A result must be an object or null');
  const result: Result = { winners: checkSeats(value.winners, seats, 'winners') };
  if (value.label !== undefined) {
    check(isText(value.label, 80), 'A result label must be short text');
    result.label = value.label;
  }
  const n = result.winners.length;
  const outcome: unknown = value.coop ?? (coop ? (n ? 'won' : 'lost') : undefined);
  if (outcome !== undefined) {
    check(
      COOP.includes(outcome as CoopOutcome),
      `A result's coop must be one of ${COOP.join(', ')}`,
    );
    check(
      n === (outcome === 'won' ? seats : 0),
      'In a cooperative game every seat wins or none does',
    );
    result.coop = outcome as CoopOutcome;
  }
  return result;
}

export function checkPeriod(value: unknown): Period {
  if (value === undefined) return 'all';
  if (isObject(value)) {
    check(isDay(value.from) && isDay(value.to) && value.from <= value.to, 'Invalid season');
    return { from: value.from, to: value.to };
  }
  check(['day', 'week', 'month', 'all'].includes(value as string), `Unknown period ${value}`);
  return value as Period;
}

export function oneOf<T extends string>(
  value: unknown,
  options: readonly T[],
  fallback: T,
  what: string,
): T {
  if (value === undefined) return fallback;
  check(options.includes(value as T), `${what} must be one of ${options.join(', ')}`);
  return value as T;
}

export function fits(setting: Setting, value: unknown): value is SettingValue {
  switch (setting.type) {
    case 'choice':
      return setting.options.some((o) => o.value === value);
    case 'number':
      return isNum(value) && value >= setting.min && value <= setting.max;
    case 'toggle':
      return typeof value === 'boolean';
  }
}

export function checkSetting(id: string, s: unknown): Setting {
  check(isId(id) && isObject(s) && isText(s.label, 60), `Invalid setting ${id}`);
  let out: Setting;
  switch (s.type) {
    case 'choice':
      check(Array.isArray(s.options) && isInt(s.options.length, 1, 20), `${id} needs options`);
      out = {
        type: 'choice',
        label: s.label,
        options: s.options.map((o: any) => {
          check(
            isObject(o) && isText(o.value, 40) && isText(o.label, 60),
            `Invalid option in ${id}`,
          );
          return { value: o.value, label: o.label };
        }),
        default: s.default,
      };
      break;
    case 'number':
      check(isNum(s.min) && isNum(s.max) && s.min <= s.max, `${id} needs min and max`);
      out = { type: 'number', label: s.label, min: s.min, max: s.max, default: s.default };
      break;
    case 'toggle':
      out = { type: 'toggle', label: s.label, default: s.default };
      break;
    default:
      return fail(`Unknown setting type in ${id}`);
  }
  check(fits(out, out.default), `The default of ${id} is not allowed`);
  if (s.description !== undefined && s.description !== '') {
    check(isText(s.description, 160), `The description of ${id} must be short text`);
    out.description = s.description;
  }
  return out;
}

/** Fills in defaults and rejects unknown or invalid values. */
export function resolveSettings(defs: Record<string, Setting>, given: Settings = {}): Settings {
  check(isObject(given), 'Settings must be an object');
  for (const id of Object.keys(given)) check(own(defs, id), `Unknown setting ${id}`);
  const out: Settings = {};
  for (const id of Object.keys(defs)) {
    const value = own(given, id) ? given[id] : defs[id].default;
    check(fits(defs[id], value), `Invalid value for ${id}`);
    out[id] = value;
  }
  return out;
}

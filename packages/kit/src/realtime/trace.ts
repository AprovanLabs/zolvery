// A sample run recorded on one engine, to compare with another.
import type { Json, Result } from '../api';
import { check, isObject } from '../runtime/check';
import type { MatchHost } from '../runtime/host';
import type { Manifest, MatchConfig } from '../runtime/protocol';
import type { Rules } from '../runtime/rules';
import { checkTape, REPLAY, startOf, type Tape } from './tape';

/** A tape and a fingerprint of the run after each chunk. */
export interface Trace extends Tape {
  marks: string[];
}

/** What a device recorded: a trace, or why recording failed. */
export type Recorded = Trace | { error: string };

/** A short fingerprint of text. It finds differences and protects nothing. */
export function fingerprint(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

export const isFingerprint = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{16}$/.test(v);

export const markOf = (m: { state: Json; cursor: number; result: Result | null; step: number }) =>
  fingerprint(JSON.stringify([m.state, m.cursor, m.result, m.step]));

export function checkMarks(marks: unknown): string[] {
  check(
    Array.isArray(marks) &&
      marks.length <= REPLAY.steps / REPLAY.chunk &&
      marks.every(isFingerprint),
    'Invalid sample run',
  );
  return marks.slice();
}

export const checkTrace = (v: unknown, max?: number): Trace => {
  check(isObject(v), 'Invalid sample run');
  return { ...checkTape(v, max), marks: checkMarks(v.marks) };
};

export const checkRecorded = (v: unknown): Recorded =>
  isObject(v) && typeof v.error === 'string' ? { error: v.error.slice(0, 300) } : checkTrace(v);

/** The match every sample run plays, or null when none can start unattended. */
export function sampleConfig(m: Manifest): MatchConfig | null {
  if (!m.realtime || (m.daily && !m.daily.generated && !m.daily.optional)) return null;
  return {
    seed: '5a17c3e9'.repeat(8),
    day: '2026-01-01',
    seats: Array.from({ length: m.seats.max }, (_, i) => ({
      name: i ? `Player ${i + 1}` : 'Player',
      bot: null,
    })),
    daily: !!m.daily?.generated,
  };
}

/**
 * A host that asks a mounted view to play the sample run natively, exactly as
 * a player's device would. Resolves `recorded` when the view hands it in.
 */
export async function sampleHost(rules: Rules, config: MatchConfig) {
  const m = await rules.call('start', config);
  const seen = {
    state: m.state,
    me: 0,
    seats: m.seats.map((s, seat) => ({ seat, name: s.name, bot: false, local: seat === 0 })),
    turn: m.turn,
    result: m.result,
    settings: m.settings,
    day: m.day,
    daily: m.daily === true,
    seq: 0,
    run: { ...startOf(m), sample: true as const },
  };
  let done!: (r: Recorded) => void;
  const recorded = new Promise<Recorded>((ok) => {
    done = ok;
  });
  const host: MatchHost = {
    get: () => seen,
    subscribe: () => () => {},
    move: async () => ({ ok: false, reason: 'This is a sample run' }),
    close() {},
    run: {
      begin: async () => {},
      async finish(tape, marks) {
        done({ ...tape, marks: marks ?? [] });
        return { ok: true };
      },
      fail: (error) => done({ error }),
    },
  };
  return { host, recorded };
}

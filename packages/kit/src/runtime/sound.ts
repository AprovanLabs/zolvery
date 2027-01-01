// Sounds a view asks its host to play. The host owns the recordings, the
// loudness, and the switch that turns them off.
import type { LoopSound, Material, Sound } from '../ui/sounds';
import { BRIDGE_NAMESPACE, type BridgeCall } from './bridge';

export const BRIDGE_SOUND = 'sound';

export type { LoopSound, Material, Sound };
export const MATERIALS: readonly Material[] = ['wood', 'glass', 'stone', 'metal', 'paper', 'soft'];
/** Sounds that come in every material. */
export const SHAPED: readonly Sound[] = ['tap', 'place', 'take', 'flip', 'hit', 'bump'];

export const SOUND_LIMITS = {
  /** Sounds in one call. */
  batch: 16,
  /** Loops at once. */
  loops: 3,
  /** Names to get ready in one call. */
  warm: 32,
  /** Semitones either way. */
  pitch: 12,
  /** Milliseconds ahead. */
  delay: 3000,
  /** Milliseconds between calls. */
  gap: 66,
  /** Milliseconds a sound may be late before it is dropped. */
  late: 150,
} as const;

export interface SoundCall {
  name: Sound;
  /** From 0 to 1. */
  force: number;
  /** Semitones. */
  pitch: number;
  /** Milliseconds from now. */
  delay: number;
  material?: Material;
}

export interface LoopCall {
  name: LoopSound;
  force: number;
  pitch: number;
}

export interface SoundBatch {
  play: SoundCall[];
  /** Every loop that should be going. Left out when they stay as they are. */
  loops?: LoopCall[];
  /** Sounds or materials likely to be heard soon. */
  warm?: string[];
  /** The player pressed something in the frame. */
  wake?: boolean;
}

const NAME = /^[a-z][A-Za-z]{1,15}$/;
export const isSoundName = (v: unknown): v is string => typeof v === 'string' && NAME.test(v);
export const isMaterial = (v: unknown): v is Material =>
  (MATERIALS as readonly unknown[]).includes(v);

const within = (v: unknown, lo: number, hi: number, or: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or;

export const forceOf = (v: unknown) => within(v, 0, 1, 1);
export const pitchOf = (v: unknown) => within(v, -SOUND_LIMITS.pitch, SOUND_LIMITS.pitch, 0);
export const delayOf = (v: unknown) => within(v, 0, SOUND_LIMITS.delay, 0);

const list = (v: unknown, most: number): Record<string, unknown>[] =>
  Array.isArray(v) ? v.slice(0, most).filter((x) => x && typeof x === 'object') : [];

/** Keeps what is well formed and brings every number into range. The player drops unknown names. */
export function readSounds(given: unknown): SoundBatch {
  const g = (given && typeof given === 'object' ? given : {}) as Record<string, unknown>;
  const out: SoundBatch = { play: [] };
  for (const s of list(g.play, SOUND_LIMITS.batch)) {
    if (!isSoundName(s.name)) continue;
    out.play.push({
      name: s.name as Sound,
      force: forceOf(s.force),
      pitch: pitchOf(s.pitch),
      delay: delayOf(s.delay),
      ...(isMaterial(s.material) && { material: s.material }),
    });
  }
  if (Array.isArray(g.loops))
    out.loops = list(g.loops, SOUND_LIMITS.loops)
      .filter((s) => isSoundName(s.name))
      .map((s) => ({
        name: s.name as LoopSound,
        force: forceOf(s.force),
        pitch: pitchOf(s.pitch),
      }));
  if (Array.isArray(g.warm)) out.warm = g.warm.slice(0, SOUND_LIMITS.warm).filter(isSoundName);
  if (g.wake === true) out.wake = true;
  return out;
}

/** Adds the call through which a view asks for sounds. */
export const soundBridge =
  (next: BridgeCall, hear: (batch: SoundBatch) => void): BridgeCall =>
  (namespace, operation, args) => {
    if (namespace !== BRIDGE_NAMESPACE || operation !== BRIDGE_SOUND)
      return next(namespace, operation, args);
    hear(readSounds(args));
    return { ok: true };
  };

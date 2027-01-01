// Plays the recorded sounds. Loaded on demand by `../sound`.
import {
  isMaterial,
  type LoopCall,
  SHAPED,
  SOUND_LIMITS,
  type Sound,
  type SoundCall,
} from 'zolvery/runtime';
import index from './packs.json';

const FILES = import.meta.glob<string>('./*.mp3', {
  query: '?url',
  import: 'default',
  eager: true,
});

interface Entry {
  pack: string;
  /** Start and length of each take, in seconds. */
  takes: number[][];
  /** Notes keep their pitch. */
  tuned: boolean;
}

export const INDEX = new Map<string, Entry>();
for (const [pack, clips] of Object.entries(
  index as Record<string, Record<string, { c: number[][]; t?: number }>>,
))
  for (const [name, e] of Object.entries(clips))
    INDEX.set(name, { pack, takes: e.c, tuned: !!e.t });

export const MIX = {
  voices: 8,
  /** Seconds between two of one sound. */
  repeat: 0.045,
  /** Sounds started in one second. */
  perSecond: 24,
  level: 0.95,
  loopLevel: 0.5,
  /** Milliseconds a sound waits for its recordings. */
  patience: 400,
};

/** Where each pack's marker peaks. Decoders that pad the start shift it. */
const MARK = 0.105;

export function shiftOf(samples: Float32Array, rate: number): number {
  let best = 0;
  let at = -1;
  const end = Math.min(samples.length, Math.floor(rate * 0.2));
  for (let i = 0; i < end; i++) {
    const v = Math.abs(samples[i]);
    if (v > best) {
      best = v;
      at = i;
    }
  }
  return best > 0.2 ? at / rate - MARK : 0;
}

export const keyOf = (name: string, material?: string) => {
  const k = `${name}.${material}`;
  return material && SHAPED.includes(name as Sound) && INDEX.has(k) ? k : name;
};

/** The pack a name or material needs. */
export const packOf = (name: string) =>
  isMaterial(name) ? (name === 'wood' ? 'core' : name) : INDEX.get(name)?.pack;

/** Loudness and brightness for a force from 0 to 1. */
export const touch = (force: number) => ({
  gain: 0.15 + 0.85 * force ** 1.4,
  cutoff: force >= 0.95 ? 0 : 900 * 2 ** (force * 4),
});

/** How far past full scale the limiter still tells levels apart. */
export const HEADROOM = 4;

/**
 * The limiter's curve for inputs up to `HEADROOM`: untouched below 0.5, then
 * bending toward 0.9. A fixed curve sounds the same in every browser, where
 * Firefox's compressor muffles short sounds that follow silence.
 */
export function limitCurve(n = 4097) {
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = ((i / (n - 1)) * 2 - 1) * HEADROOM;
    const a = Math.abs(x);
    curve[i] = a <= 0.5 ? x : Math.sign(x) * (0.5 + 0.4 * Math.tanh((a - 0.5) / 0.4));
  }
  return curve;
}

/** Admits sounds within the limits. Times are in seconds. */
export function gate() {
  const last = new Map<string, number>();
  let recent: number[] = [];
  return (name: string, at: number) => {
    const was = last.get(name);
    if (was !== undefined && Math.abs(at - was) < MIX.repeat) return false;
    recent = recent.filter((t) => t > at - 1);
    if (recent.length >= MIX.perSecond) return false;
    if (last.size > 200) last.clear();
    recent.push(at);
    last.set(name, at);
    return true;
  };
}

export interface Mixer {
  attach(audio: AudioContext): void;
  warm(names: readonly string[]): void;
  play(calls: readonly SoundCall[], patience?: number): void;
  loops(who: object, loops: readonly LoopCall[]): void;
  hush(): void;
}

interface Pack {
  buffer: AudioBuffer;
  shift: number;
}
interface Voice {
  src: AudioBufferSourceNode;
  gain: GainNode;
  at: number;
}

export function createMixer(): Mixer {
  let audio: AudioContext | null = null;
  let out: GainNode;
  let decoder: BaseAudioContext | null = null;
  const bytes = new Map<string, Promise<ArrayBuffer | null>>();
  const packs = new Map<string, Pack>();
  const decoding = new Map<string, Promise<Pack | null>>();
  const taken = new Map<string, number>();
  let voices: Voice[] = [];
  let admit = gate();
  let era = 0;
  const wanted = new Map<object, readonly LoopCall[]>();
  const going = new Map<string, Voice & { who: object }>();

  const fetchPack = (pack: string) => {
    let b = bytes.get(pack);
    if (!b) {
      const url = FILES[`./${pack}.mp3`];
      b = url
        ? fetch(url)
            .then((r) => (r.ok ? r.arrayBuffer() : null))
            .catch(() => null)
        : Promise.resolve(null);
      bytes.set(pack, b);
      void b.then((got) => got || bytes.delete(pack));
    }
    return b;
  };

  const decode = (pack: string): Promise<Pack | null> => {
    let d = decoding.get(pack);
    if (d) return d;
    // Decoding ahead of the first press keeps the first sound on time.
    decoder ??= audio ?? new OfflineAudioContext(1, 1, 32000);
    const by = decoder;
    d = fetchPack(pack).then(async (b) => {
      try {
        if (!b) throw new Error('missing');
        const buffer = await by.decodeAudioData(b.slice(0));
        const p = { buffer, shift: shiftOf(buffer.getChannelData(0), buffer.sampleRate) };
        packs.set(pack, p);
        bytes.delete(pack);
        return p;
      } catch {
        decoding.delete(pack);
        return null;
      }
    });
    decoding.set(pack, d);
    return d;
  };

  const live = () => !!audio && audio.state === 'running' && !document.hidden;

  const stop = (v: Voice, fade = 0.03) => {
    const t = audio!.currentTime;
    v.gain.gain.cancelScheduledValues(t);
    v.gain.gain.setTargetAtTime(0, t, fade / 3);
    try {
      v.src.stop(t + fade * 2);
    } catch {}
  };

  const voice = (p: Pack, gain: number, cutoff: number, rate: number) => {
    const a = audio!;
    const src = a.createBufferSource();
    src.buffer = p.buffer;
    src.playbackRate.value = rate;
    const g = a.createGain();
    g.gain.value = gain;
    if (cutoff) {
      const f = a.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = cutoff;
      f.Q.value = 0.5;
      src.connect(f).connect(g);
    } else src.connect(g);
    g.connect(out);
    return { src, gain: g };
  };

  const start = (key: string, e: Entry, p: Pack, c: SoundCall, delay: number) => {
    if (!live()) return;
    const at = audio!.currentTime + delay / 1000;
    if (!admit(`${c.name}:${c.pitch}`, at)) return;
    const n = e.takes.length;
    const before = taken.get(key) ?? -1;
    let i = Math.floor(Math.random() * n);
    if (n > 1 && i === before) i = (i + 1) % n;
    taken.set(key, i);
    const [from, length] = e.takes[i];
    const wobble = e.tuned ? 0 : (Math.random() - 0.5) * 0.7;
    const level = e.tuned ? 1 : 0.9 + Math.random() * 0.15;
    const rate = 2 ** ((c.pitch + wobble) / 12);
    const { gain, cutoff } = touch(c.force);
    const sounding = voices.filter((v) => v.at <= at);
    if (sounding.length >= MIX.voices) {
      const old = sounding[0];
      voices = voices.filter((v) => v !== old);
      stop(old);
    } else if (voices.length >= MIX.voices * 3) return;
    const v = { ...voice(p, gain * level, cutoff, rate), at };
    voices.push(v);
    v.src.onended = () => {
      voices = voices.filter((o) => o !== v);
      v.gain.disconnect();
    };
    v.src.start(at, Math.max(0, from + p.shift), length);
  };

  const sync = () => {
    const want = new Map<string, { who: object; l: LoopCall }>();
    for (const [who, list] of wanted)
      for (const l of list)
        if (INDEX.get(l.name)?.pack === 'loops' && want.size < SOUND_LIMITS.loops)
          want.set(l.name, { who, l });
    for (const [name, v] of going)
      if (!want.has(name) || !live()) {
        stop(v, 0.12);
        going.delete(name);
      }
    if (!want.size) return;
    const p = packs.get('loops');
    if (!p) {
      void decode('loops').then((got) => got && sync());
      return;
    }
    if (!live()) return;
    const t = audio!.currentTime;
    for (const [name, { who, l }] of want) {
      const gain = touch(l.force).gain * MIX.loopLevel;
      const rate = 2 ** (l.pitch / 12);
      let v = going.get(name);
      if (!v) {
        const [from, length] = INDEX.get(name)!.takes[0];
        v = { ...voice(p, 0, 0, rate), at: t, who };
        v.src.loop = true;
        v.src.loopStart = from + p.shift;
        v.src.loopEnd = from + p.shift + length;
        v.src.start(t, from + p.shift);
        going.set(name, v);
      }
      v.gain.gain.setTargetAtTime(gain, t, 0.05);
      v.src.playbackRate.setTargetAtTime(rate, t, 0.08);
    }
  };

  void decode('core');
  return {
    attach(a) {
      audio = a;
      out = a.createGain();
      out.gain.value = MIX.level / HEADROOM;
      const limit = a.createWaveShaper();
      limit.curve = limitCurve();
      out.connect(limit).connect(a.destination);
      a.addEventListener('statechange', sync);
    },
    warm(names) {
      for (const n of names) {
        const pack = packOf(n);
        if (pack) void decode(pack);
      }
    },
    play(calls, patience = MIX.patience) {
      if (!audio || document.hidden) return;
      const asked = performance.now();
      const mine = era;
      for (const c of calls) {
        const key = keyOf(c.name, c.material);
        const e = INDEX.get(key);
        if (!e || e.pack === 'loops' || c.force <= 0) continue;
        const p = packs.get(e.pack);
        if (p && live()) {
          start(key, e, p, c, c.delay);
          continue;
        }
        // A material still loading borrows wood.
        const plain = key !== c.name ? packs.get('core') : undefined;
        if (plain && live()) {
          void decode(e.pack);
          start(c.name, INDEX.get(c.name)!, plain, c, c.delay);
          continue;
        }
        const ready = Promise.all([decode(e.pack), audio.state === 'running' || audio.resume()]);
        void ready.then(
          ([got]) => {
            const late = performance.now() - asked;
            if (got && mine === era && late - c.delay <= patience)
              start(key, e, got, c, Math.max(0, c.delay - late));
          },
          () => undefined,
        );
      }
    },
    loops(who, list) {
      if (list.length) wanted.set(who, list);
      else wanted.delete(who);
      sync();
    },
    hush() {
      era++;
      wanted.clear();
      if (!audio) return;
      for (const v of voices) stop(v);
      for (const v of going.values()) stop(v);
      voices = [];
      going.clear();
      admit = gate();
    },
  };
}

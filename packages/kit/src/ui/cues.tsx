// Short synthesized sounds for games played against a clock.
import { useContext } from 'react';
import { MatchContext } from '../view/context';
import { attended, prefer, usePreferences } from '../view/prefer';
import { cx } from './base';

export type Cue = 'count' | 'go' | 'got' | 'pass' | 'foul' | 'tick' | 'end';

/** Notes as [hertz, start, length] in seconds. */
const CUES: Record<Cue, { wave: OscillatorType; gain: number; notes: number[][] }> = {
  count: { wave: 'sine', gain: 0.12, notes: [[440, 0, 0.12]] },
  go: { wave: 'sine', gain: 0.14, notes: [[880, 0, 0.25]] },
  got: {
    wave: 'triangle',
    gain: 0.16,
    notes: [
      [660, 0, 0.1],
      [990, 0.08, 0.18],
    ],
  },
  pass: {
    wave: 'triangle',
    gain: 0.12,
    notes: [
      [392, 0, 0.1],
      [294, 0.08, 0.16],
    ],
  },
  foul: { wave: 'square', gain: 0.05, notes: [[160, 0, 0.25]] },
  tick: { wave: 'sine', gain: 0.06, notes: [[1200, 0, 0.04]] },
  end: {
    wave: 'sawtooth',
    gain: 0.07,
    notes: [
      [220, 0, 0.22],
      [220, 0.28, 0.22],
      [196, 0.56, 0.6],
    ],
  },
};

let audio: AudioContext | null = null;

/** Wakes sound up. Browsers allow it only after a press, so call it from one. */
export function wakeCues() {
  if (!attended()) return;
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') void audio.resume().catch(() => undefined);
  } catch {
    // No sound here.
  }
}

function play(cue: Cue) {
  wakeCues();
  if (!audio) return;
  const { wave, gain, notes } = CUES[cue];
  for (const [hz, at, len] of notes) {
    const t = audio.currentTime + at;
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = wave;
    o.frequency.value = hz;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(audio.destination);
    o.start(t);
    o.stop(t + len + 0.02);
  }
}

/**
 * Plays a short sound, such as `cue('got')` or `cue('end')`, unless the player
 * turned sounds off. `<TimedTurn>` and `<Countdown>` play their own.
 */
export function useCue(): (cue: Cue) => void {
  const on = usePreferences().sound ?? true;
  return (cue) => {
    if (on) play(cue);
  };
}

/** A quiet switch for game sounds. The choice is remembered for every game. */
export function SoundSwitch({ className }: { className?: string }) {
  const match = useContext(MatchContext);
  const on = usePreferences().sound ?? true;
  if (match && (match.result || !match.seats.some((s) => s.local))) return null;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className={cx('z-auto', className)}
      onClick={() => {
        prefer({ sound: !on });
        if (!on) play('got');
      }}
    >
      <i aria-hidden="true" />
      Sound
    </button>
  );
}

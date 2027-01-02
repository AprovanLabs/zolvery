// Whether games make sound here, and the way their sounds reach the player.
// The player and its recordings load only once a board is ready with sound on.
import { useSyncExternalStore } from 'react';
import type { LoopCall, SoundBatch, SoundCall } from 'zolvery/runtime';
import { host } from './host';
import { recall, remember } from './memory';
import { prefer, preferred, watchPreferences } from './prefer';
import type { Mixer } from './sounds/mixer';

const listeners = new Set<() => void>();
const tell = () => {
  for (const l of listeners) l();
};

/** Inside another site, sound starts off and the choice lasts for the visit. */
const framed = () =>
  typeof window !== 'undefined' &&
  (window !== window.top || location.pathname.startsWith('/embed'));
let visiting = false;

export function soundOn(): boolean {
  if (host.chat) return recall<boolean>('sound.chat') === true;
  if (framed()) return visiting;
  return preferred().sound ?? true;
}

export function watchSound(l: () => void) {
  listeners.add(l);
  const off = watchPreferences(l);
  return () => {
    listeners.delete(l);
    off();
  };
}
export const useSoundOn = () => useSyncExternalStore(watchSound, soundOn, soundOn);

let audio: AudioContext | null = null;
let mixer: Mixer | null = null;
let loading: Promise<Mixer | null> | null = null;
const waiting = new Set<string>();

/** Opens audio. Browsers allow it only once the page or a frame in it was pressed. */
function wake() {
  if (!soundOn() || typeof AudioContext === 'undefined') return;
  try {
    if (!audio) {
      // Follow the silent switch and leave the player's music playing.
      const session = (navigator as { audioSession?: { type: string } }).audioSession;
      if (session) session.type = 'ambient';
      audio = new AudioContext({ latencyHint: 'interactive' });
      if (mixer) mixer.attach(audio);
    }
    if (audio.state !== 'running' && !document.hidden) void audio.resume().catch(() => undefined);
  } catch {
    // No sound here.
  }
}

function load(): Promise<Mixer | null> {
  loading ??= import('./sounds/mixer').then(
    (m) => {
      mixer = m.createMixer();
      if (audio) mixer.attach(audio);
      mixer.warm([...waiting]);
      waiting.clear();
      resume();
      return mixer;
    },
    () => {
      loading = null;
      return null;
    },
  );
  return loading;
}

const held = new Map<object, LoopCall[]>();
const resume = () => {
  if (mixer && soundOn()) for (const [who, loops] of held) mixer.loops(who, loops);
};
const PRESSES = ['pointerdown', 'pointerup', 'keydown', 'touchend'] as const;
let open = 0;
const sight = () => {
  if (!audio) return;
  if (document.hidden) {
    mixer?.hush();
    void audio.suspend().catch(() => undefined);
  } else {
    wake();
    resume();
  }
};

export function setSound(on: boolean) {
  if (host.chat) remember('sound.chat', on);
  else if (framed()) visiting = on;
  else prefer({ sound: on });
  tell();
  if (!on) {
    mixer?.hush();
    return;
  }
  wake();
  const asked = performance.now();
  void load().then((m) => {
    resume();
    if (m && soundOn() && performance.now() - asked < 2000)
      m.play([{ name: 'place', force: 1, pitch: 0, delay: 0 }], 2000);
  });
}

/** Gets sound ready for a `cue` to come. Call from a press. */
export function readyCue() {
  if (!soundOn()) return;
  wake();
  void load();
}

/** One sound from the app itself, such as when other players were found. */
export function cue(name: SoundCall['name']) {
  if (!soundOn() || document.hidden) return;
  if (navigator.userActivation?.hasBeenActive) wake();
  if (!audio) return;
  void load().then((m) => {
    if (m && soundOn()) m.play([{ name, force: 1, pitch: 0, delay: 0 }], 2000);
  });
}

/** Sound for one mounted frame. Recordings wait for `load`, so the board downloads first. */
export function soundFor() {
  const who = {};
  let wanted = false;
  let calls = 0;
  let since = 0;
  if (open++ === 0) {
    for (const e of PRESSES) addEventListener(e, wake, true);
    document.addEventListener('visibilitychange', sight);
  }
  const ready = () => {
    if (!soundOn()) {
      mixer?.hush();
      return;
    }
    if (wanted) void load();
    if (navigator.userActivation?.hasBeenActive) wake();
  };
  ready();
  const off = watchSound(ready);
  const want = () => {
    if (wanted) return;
    wanted = true;
    if (soundOn()) void load();
  };
  return {
    load: want,
    hear(b: SoundBatch) {
      const t = performance.now();
      if (t - since > 1000) {
        since = t;
        calls = 0;
      }
      if (b.loops) {
        held.set(who, b.loops);
        if (mixer && soundOn()) mixer.loops(who, b.loops);
      }
      if (++calls > 30) return;
      if (b.warm) {
        if (mixer) mixer.warm(b.warm);
        else for (const n of b.warm) if (waiting.size < 64) waiting.add(n);
      }
      if (!soundOn()) return;
      if (b.wake) wake();
      if (b.play.length || b.loops?.length) want();
      if (!mixer) return;
      if (b.play.length) mixer.play(b.play);
    },
    stop() {
      off();
      held.delete(who);
      mixer?.loops(who, []);
      if (--open > 0) return;
      for (const e of PRESSES) removeEventListener(e, wake, true);
      document.removeEventListener('visibilitychange', sight);
      mixer?.hush();
    },
  };
}

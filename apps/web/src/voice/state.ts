// What the button, the pill, and the settings share.
import { useSyncExternalStore } from 'react';
import type { GameDetail, VoiceSetup } from 'zolvery/platform';
import { api, useLoad, useSession } from '../app/api';
import { recall, remember } from '../app/memory';

export interface VoicePrefs {
  /** Milliseconds before a move plays. 0 waits for a yes. */
  wait: number;
  /** Listens for one command after each tap. */
  once: boolean;
  /** Reads replies aloud. */
  speak: boolean;
  /** Takes typed commands. */
  type: boolean;
}

const USUAL: VoicePrefs = { wait: 1500, once: false, speak: false, type: false };
const WAITS = [1500, 3000, 0];

function read(): VoicePrefs {
  const p = recall<Partial<VoicePrefs>>('voice') ?? {};
  return {
    wait: WAITS.includes(p.wait as number) ? p.wait! : USUAL.wait,
    once: p.once === true,
    speak: p.speak === true,
    type: p.type === true,
  };
}

interface State {
  /** The account that agreed on this device. */
  agreed: string | null;
  /** Stays on from game to game until the page is left. */
  on: boolean;
  /** True while the player is asked to agree. */
  asking: boolean;
  prefs: VoicePrefs;
}

let state: State = {
  agreed: recall<string>('voice.agreed'),
  on: false,
  asking: false,
  prefs: read(),
};
const watchers = new Set<() => void>();
const watch = (fn: () => void) => {
  watchers.add(fn);
  return () => void watchers.delete(fn);
};
export const voiceState = () => state;
export function useVoice() {
  const s = useSyncExternalStore(watch, voiceState);
  const me = useSession().actor.id;
  return s.on && s.agreed !== me ? { ...s, on: false } : s;
}

export function setVoice(next: Partial<State>) {
  state = { ...state, ...next };
  if (next.agreed) remember('voice.agreed', next.agreed);
  if (next.prefs) remember('voice', next.prefs);
  for (const w of watchers) w();
}
export const preferVoice = (p: Partial<VoicePrefs>) =>
  setVoice({ prefs: { ...state.prefs, ...p } });

const known = new Map<string, Promise<VoiceSetup>>();
const MOST = 50;

/** What the server offers for this game, or null. */
export function useOffer(game: GameDetail): VoiceSetup | null {
  const key = `${useSession().actor.id} ${game.version}`;
  const got = useLoad(key, () => {
    let p = known.get(key);
    if (!p) {
      if (known.size >= MOST) known.clear();
      p = api<VoiceSetup>(`/voice?game=${encodeURIComponent(game.slug)}`);
      p.catch(() => known.delete(key));
      known.set(key, p);
    }
    return p;
  });
  return got.status === 'ready' && got.data.offered ? got.data : null;
}

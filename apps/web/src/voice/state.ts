// What the button, the switches, the pill, and the settings share.
import { useSyncExternalStore } from 'react';
import type { GameDetail, VoiceSetting, VoiceSetup } from 'zolvery/platform';
import { api, explain, useLoad, useSession } from '../app/api';
import { recall, remember } from '../app/memory';
import { synced } from '../app/synced';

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
  prefs: VoicePrefs;
}

let state: State = { agreed: recall<string>('voice.agreed'), prefs: read() };
const watchers = new Set<() => void>();
const watch = (fn: () => void) => {
  watchers.add(fn);
  return () => void watchers.delete(fn);
};

const owned = ({ account, on }: VoiceSetting) => ({ account, value: on });
/** Whether the account has voice control on. */
export const voiceOn = synced<boolean>({
  channel: 'voice',
  get: async () => owned(await api<VoiceSetup>('/voice')),
  save: async ({ account, value }) =>
    owned(await api<VoiceSetting>('/voice', { account, on: value } satisfies VoiceSetting)),
  explain,
});

export const voiceState = () => state;
/** Voice control as this device has it. It is on here once the player agreed here. */
export function useVoice() {
  const s = useSyncExternalStore(watch, voiceState);
  const me = useSession().actor.id!;
  const kept = voiceOn.use(me);
  const agreed = s.agreed === me;
  return {
    prefs: s.prefs,
    agreed,
    /** False until the account's choice is known. */
    ready: kept.value !== undefined,
    on: agreed && kept.value === true,
    arrived: kept.arrived,
    problem: kept.problem,
    turn: (on: boolean) => {
      if (kept.value !== on) voiceOn.set(on);
    },
  };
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
/** Answers already in, so a control that opens later shows at once. */
const answered = new Map<string, VoiceSetup>();
const MOST = 50;

/** What the server offers for this game, or null. */
export function useOffer(game: GameDetail): VoiceSetup | null {
  const key = `${useSession().actor.id} ${game.version}`;
  const got = useLoad(key, () => {
    let p = known.get(key);
    if (!p) {
      if (known.size >= MOST) {
        known.clear();
        answered.clear();
      }
      p = api<VoiceSetup>(`/voice?game=${encodeURIComponent(game.slug)}`);
      p.then(
        (o) => {
          answered.set(key, o);
          voiceOn.learn(owned(o));
        },
        () => known.delete(key),
      );
      known.set(key, p);
    }
    return p;
  });
  const o = got.status === 'ready' ? got.data : answered.get(key);
  return o?.offered ? o : null;
}

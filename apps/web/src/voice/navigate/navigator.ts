// Follows the page and gives voice control its commands.
import type { MatchHost, Move, Observation } from 'zolvery/runtime';
import type { Decider } from 'zolvery/voice';
import { onMove } from '../../app/router';
import type { Choice, Moment } from '../choices';
import { type Control, createControl, type Outside, type Setup } from '../control';
import { type Around, look, placeNow, type Seen, settled } from './page';
import { type Reading, readingOf } from './read';

const WORDS = {
  miss: "I didn't catch a command",
  moved: 'The page changed',
  say: 'Say what to do',
  none: 'Listening',
};

/** Longest the page may take to settle before its controls are read again. */
const SETTLE = 250;

const els = new WeakMap<Moment, HTMLElement[]>();
/** The element a choice of voice navigation stands for. */
export const elementOf = (c: Choice) =>
  (c.touch && els.get(c.touch.m)?.[c.touch.targets[0]]) ?? null;

function take(around: Around): { seen: Seen; r: Reading } {
  const seen = look(around);
  const r = readingOf(seen.screen);
  els.set(r.moment, seen.els);
  return { seen, r };
}

/** Commands for the app while a match has the microphone. */
export function outsideOf(around: Around, heard: string): Outside | null {
  const { r } = take(around);
  const got = r.read(heard, true);
  if (!got) return null;
  const bind = (c: Choice): Choice => ({
    ...c,
    run: async () => {
      const out = await r.run(c.move!);
      await settled();
      return out;
    },
  });
  if ('say' in got) return got;
  if ('go' in got) return got.go.move ? { go: bind(got.go) } : null;
  if ('ask' in got) {
    const ask = got.ask.filter((c) => c.move).map(bind);
    return ask.length ? { ask } : null;
  }
  return null;
}

export function createNavigator(
  around: () => Around,
  setup: Omit<Setup, 'host' | 'game' | 'look' | 'words'> & { decide: Decider },
): Control {
  let now = take(around());
  let seen: Observation = {
    state: null,
    me: 0,
    seats: [],
    turn: [0],
    result: null,
    settings: {},
    day: '',
    seq: 0,
  };
  const watchers = new Set<() => void>();
  let edits = 0;
  let busy = false;
  /** A command heard while the last one was taking effect. */
  let later: string | null = null;

  /** Reads the page again. Moving to another page or layer drops whatever was waiting. */
  const refresh = (always: boolean) => {
    const next = take(around());
    const moved = next.seen.key !== now.seen.key;
    if (!moved && !always) return;
    now = next;
    if (moved) {
      seen = { ...seen, seq: seen.seq + 1 };
      for (const w of watchers) w();
    } else edits++;
  };
  const host: MatchHost = {
    get: () => seen,
    subscribe(fn) {
      watchers.add(fn);
      return () => void watchers.delete(fn);
    },
    async move(m: Move) {
      busy = true;
      try {
        const out = await now.r.run(m);
        await settled();
        return out;
      } finally {
        busy = false;
        refresh(true);
        const next = later;
        later = null;
        if (next) setTimeout(() => hear(next));
      }
    },
    close() {},
  };

  /** Before a command, unless one is under way. */
  const hear = (t: string) => {
    if (busy) {
      later = t;
      return;
    }
    refresh(!c.busy());
    c.hear(t);
  };
  const ear = setup.recognizer;
  const c = createControl({
    ...setup,
    host,
    game: 'Zolvery',
    words: WORDS,
    look: async () => now.r.moment,
    session: {
      edits: () => edits,
      watch: () => () => {},
      move: (m) => host.move(m),
      news: () => undefined,
    },
    recognizer: ear && {
      listen: (to, hints) =>
        ear.listen(
          {
            ...to,
            final: hear,
          },
          hints,
        ),
    },
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!busy && placeNow() !== now.seen.key) refresh(false);
    }, SETTLE);
  };
  const changes = new MutationObserver((all) => {
    if (
      all.some(
        (m) =>
          !(m.target instanceof Element ? m.target : m.target.parentElement)?.closest(
            '.voice-dock, .voice-marks',
          ),
      )
    )
      soon();
  });
  changes.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['open'],
  });
  const off = onMove(soon);

  return {
    ...c,
    hear: (t) => void hear(t),
    close() {
      later = null;
      clearTimeout(timer);
      changes.disconnect();
      off();
      c.close();
    },
  };
}

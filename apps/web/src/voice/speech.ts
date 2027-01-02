// Speech recognition, whichever engine does it. Audio never leaves the engine.
import { HINTS } from 'zolvery/platform';
import { type Ear, host } from '../app/host';

/** Why listening ended without being asked to. */
export type Deaf = 'blocked' | 'none' | 'offline' | 'failed';

export interface Hearing {
  /** Words so far in the phrase under way. */
  partial(text: string): void;
  /** A whole phrase. */
  final(text: string): void;
  stopped(why: Deaf): void;
}

/** Anything that turns speech into phrases. */
export interface Recognizer {
  /** Listens until the returned function is called. Call straight from a tap where possible. */
  listen(to: Hearing, hints?: string[]): () => void;
}

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: any) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
  start(): void;
  abort(): void;
}
type Engine = new () => Recognition;

const LANG = 'en-US';
/** Quiet this long ends a phrase the engine keeps open. */
const QUIET = 1800;
/** Sessions in a row that end at once before giving up. */
const TRIES = 5;

const engine = (): Engine | undefined => {
  const w = globalThis as { SpeechRecognition?: Engine; webkitSpeechRecognition?: Engine };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};

const ENDS: Record<string, Deaf> = {
  'not-allowed': 'blocked',
  'service-not-allowed': 'blocked',
  'audio-capture': 'none',
  'language-not-supported': 'none',
  network: 'offline',
};

/** Phrases in a row that a session on trial leaves open before it is given up. */
const OPEN = 2;

/**
 * Whether one session can hear phrase after phrase. Android beeps whenever a
 * session starts. Before Chrome 157 its continuous sessions repeated results.
 */
export function keepsListening(agent = globalThis.navigator?.userAgent ?? ''): boolean {
  if (!/Android/i.test(agent)) return true;
  return Number(/Chrome\/(\d+)/.exec(agent)?.[1] ?? 0) >= 157;
}

/** Errors that say nothing against a continuous session. */
const ORDINARY = new Set(['not-allowed', 'no-speech', 'no-match']);

/** The browser's own recognition, restarted whenever a session ends. */
export function browserRecognizer(
  Make: Engine,
  continuous = keepsListening(),
  // Whether to go back to one phrase a session if continuous ones fail here.
  trial = continuous && /Android/i.test(globalThis.navigator?.userAgent ?? ''),
): Recognizer {
  let cut = 0;
  const single = () => {
    trial = continuous = false;
  };
  return {
    listen(to) {
      let live = true;
      let r: Recognition | null = null;
      let again: ReturnType<typeof setTimeout> | undefined;
      let quiet: ReturnType<typeof setTimeout> | undefined;
      let quick = 0;
      let held = '';

      const drop = () => {
        clearTimeout(quiet);
        clearTimeout(again);
        if (!r) return;
        r.onresult = r.onerror = r.onend = r.onstart = null;
        try {
          r.abort();
        } catch {}
        r = null;
      };
      const end = (why: Deaf) => {
        live = false;
        drop();
        to.stopped(why);
      };
      const finish = (text: string) => {
        clearTimeout(quiet);
        held = '';
        if (text.trim()) to.final(text.trim());
      };
      const later = (ms: number) => {
        drop();
        if (live) again = setTimeout(begin, ms);
      };

      function begin() {
        if (!live) return;
        const now = new Make();
        r = now;
        const began = Date.now();
        let heard = false;
        let next = 0;
        now.lang = LANG;
        now.continuous = continuous;
        now.interimResults = true;
        now.maxAlternatives = 1;
        now.onresult = (e) => {
          heard = true;
          quick = 0;
          let open = '';
          for (let i = next; i < e.results.length; i++) {
            const res = e.results[i];
            const text: string = res[0]?.transcript ?? '';
            if (res.isFinal) {
              next = i + 1;
              cut = 0;
              finish(open + text);
              open = '';
              if (r !== now) return;
            } else open += text;
          }
          held = open.trim();
          clearTimeout(quiet);
          if (!held) return;
          to.partial(held);
          quiet = setTimeout(() => {
            const text = held;
            if (trial && ++cut >= OPEN) single();
            later(0);
            finish(text);
          }, QUIET);
        };
        now.onerror = ({ error }) => {
          if (trial && !heard && !ORDINARY.has(error)) {
            single();
            return later(300);
          }
          if (Object.hasOwn(ENDS, error)) end(ENDS[error]);
        };
        now.onend = () => {
          if (held) finish(held);
          if (r !== now) return;
          quick = !heard && Date.now() - began < 1000 ? quick + 1 : 0;
          if (trial && quick) single();
          if (quick >= TRIES) return end('failed');
          later(quick ? 300 * quick : 100);
        };
        try {
          now.start();
        } catch {
          end('failed');
        }
      }
      begin();
      return () => {
        live = false;
        drop();
      };
    },
  };
}

/** A native app's recognition over the bridge. */
export function nativeRecognizer(ear: Ear): Recognizer {
  return {
    listen(to, hints) {
      let live = true;
      const off = ear.on(({ text, final, stopped }) => {
        if (!live) return;
        if (stopped) {
          live = false;
          off();
          to.stopped(stopped === 'blocked' ? 'blocked' : stopped === 'none' ? 'none' : 'failed');
        } else if (typeof text === 'string' && text.trim()) {
          if (final) to.final(text.trim());
          else to.partial(text.trim());
        }
      });
      const likely = [...new Set(hints?.map((h) => h.trim()))].filter(
        (h) => h && h.length <= HINTS.length,
      );
      void ear.listen(true, likely.slice(0, HINTS.count)).then((s) => {
        if (!live || s === 'on') return;
        live = false;
        off();
        to.stopped(s === 'blocked' ? 'blocked' : s === 'none' ? 'none' : 'failed');
      });
      return () => {
        if (!live) return;
        live = false;
        off();
        void ear.listen(false);
      };
    },
  };
}

/** A recognizer that can pass one open session from a listener to the next. */
export interface Handed extends Recognizer {
  /** Runs `fn`. A session it ends stays open for the next `listen`. */
  hand(fn: () => void): void;
  /** Ends a session that nobody took over. */
  free(): void;
  close(): void;
}

/** Longest a session waits for its next listener. */
const GAP = 5000;

/**
 * Lets listeners follow one another without closing the microphone between
 * them. Words heard in between are dropped.
 */
export function handedOver(r: Recognizer): Handed {
  let to: Hearing | null = null;
  let stop: (() => void) | null = null;
  let handing = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const close = () => {
    clearTimeout(timer);
    const end = stop;
    stop = null;
    to = null;
    end?.();
  };
  return {
    listen(next, hints) {
      clearTimeout(timer);
      if (to) close();
      to = next;
      if (!stop) {
        let gone = false;
        const end = r.listen(
          {
            partial: (text) => to?.partial(text),
            final: (text) => to?.final(text),
            stopped(why) {
              gone = true;
              const was = to;
              stop = null;
              close();
              was?.stopped(why);
            },
          },
          hints,
        );
        if (gone) return () => {};
        stop = end;
      }
      return () => {
        if (to !== next) return;
        if (!handing) return close();
        to = null;
        timer = setTimeout(close, GAP);
      };
    },
    hand(fn) {
      handing = true;
      try {
        fn();
      } finally {
        handing = false;
      }
    },
    free() {
      if (!to) close();
    },
    close,
  };
}

/** The recognizer this device offers, or null. */
export async function findRecognizer(): Promise<Recognizer | null> {
  if (host.ear) return (await host.ear.offered()) ? nativeRecognizer(host.ear) : null;
  const Make = engine();
  return Make ? browserRecognizer(Make) : null;
}

/** Reads text aloud. Resolves when done. */
export function speak(text: string): Promise<void> {
  const s = globalThis.speechSynthesis;
  if (!s || !text) return Promise.resolve();
  return new Promise((done) => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = LANG;
    const t = setTimeout(done, 2000 + text.length * 90);
    u.onend = u.onerror = () => {
      clearTimeout(t);
      done();
    };
    s.cancel();
    s.speak(u);
  });
}

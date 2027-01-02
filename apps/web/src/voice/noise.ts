// Notices a room where other talk keeps reaching the microphone.
import { gameWords, mentionsGame } from 'zolvery/voice';
import { type Choice, choicesOf, type Moment, situationOf } from './choices';

export const NOISE = {
  /** Off-topic phrases, within `span` and with no move between, that make a room noisy. */
  phrases: 4,
  span: 2 * 60_000,
  /** How often one off-topic phrase still reaches the model in a noisy room. */
  every: 30_000,
  /** Longest that other speech may hold one countdown. */
  hold: 4000,
};

export function noiseWatch(game: string, now = () => Date.now()) {
  let heard: { at: number; weight: number }[] = [];
  let noisy = false;
  let passed = 0;
  const known = new WeakMap<Moment, Set<string>>();
  let latest: Set<string> = new Set();

  const wordsOf = (m: Moment) => {
    let w = known.get(m);
    if (!w) {
      const d = m.seen;
      w = gameWords([
        game,
        situationOf(m),
        d.status,
        ...d.actions.flatMap((a) => [a.label, ...(a.aliases ?? [])]),
        ...d.groups.flatMap((g) => g.things.flatMap((t) => [t.label, ...(t.aliases ?? [])])),
        ...choicesOf(m).map((c: Choice) => `${c.label} ${c.text}`),
      ]);
      known.set(m, w);
    }
    latest = w;
    return w;
  };

  return {
    noisy: () => noisy,
    /** Whether `text` could be meant for the game. Without `m`, the last moment seen serves. */
    mentions: (text: string, m?: Moment) => mentionsGame(text, m ? wordsOf(m) : latest),
    learn: (m: Moment) => void wordsOf(m),
    /**
     * Counts a phrase that chose nothing. One that mentions the game counts
     * half. True when this makes the room noisy.
     */
    stray(half = false): boolean {
      if (noisy) return false;
      const t = now();
      heard = [...heard.filter((h) => t - h.at < NOISE.span), { at: t, weight: half ? 0.5 : 1 }];
      if (heard.reduce((n, h) => n + h.weight, 0) < NOISE.phrases) return false;
      noisy = true;
      heard = [];
      passed = t;
      return true;
    },
    /** Whether an off-topic phrase may reach the model now. */
    passes(): boolean {
      if (!noisy) return true;
      if (now() - passed < NOISE.every) return false;
      passed = now();
      return true;
    },
    calm() {
      heard = [];
      noisy = false;
    },
  };
}

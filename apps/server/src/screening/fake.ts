// A stand-in for development and tests that reacts to a few harmless words.
import { CONCERNS, type Concern, type ConcernScores } from 'zolvery/platform';
import { ModelError } from '../assist/provider';
import { MODELS, type Screener } from './models';

/** Scores where every concern is unlikely except those given. */
export const scoresWith = (some: ConcernScores = {}): ConcernScores => ({
  ...Object.fromEntries(CONCERNS.map((c) => [c, 0.01])),
  ...some,
});

const TRIGGERS: [RegExp, Concern, number][] = [
  [/\bgrumble\b/i, 'harassment', 0.6],
  [/\bsnark\b/i, 'harassment', 0.97],
  [/\bforlorn\b/i, 'selfharm', 0.8],
];

/**
 * "grumble" holds an entry, "snark" refuses it, "forlorn" holds it urgently,
 * and "outage" fails the call.
 */
export const fakeScreener = (): Screener => ({
  model: 'stand-in',
  policy: MODELS[0].policy,
  quote: () => 200,
  async ask({ state }) {
    const text = String((state as { player_entry: string }).player_entry);
    if (/\boutage\b/i.test(text)) throw new ModelError('Down', 0);
    return {
      scores: scoresWith(
        Object.fromEntries(TRIGGERS.filter(([re]) => re.test(text)).map(([, c, v]) => [c, v])),
      ),
      cost: 40,
    };
  },
});
